import json
import unittest
from unittest.mock import patch
from engine import file_knowledge as fk


class FakeBlob:
    def __init__(self):
        self.data = {}
    def put_blob(self, path, body, **kwargs):
        self.data[path] = bytes(body)
    def query_blobs(self, prefix, page_size=1000):
        return [type("Item", (), {"pathname": p}) for p in self.data if p.startswith(prefix)]
    def get_blob(self, path, access="private"):
        return type("Blob", (), {"body": self.data[path]})()


class FileKnowledgeTests(unittest.TestCase):
    def setUp(self):
        self.blob = FakeBlob()
        self.client = patch.object(fk, "_client", return_value=self.blob)
        self.client.start()
    def tearDown(self):
        self.client.stop()

    def test_private_upload_and_owner_scoped_search(self):
        result = fk.ingest_file(data=b"authorization invariant", filename="../../audit.txt",
                                mime_type="text/plain", owner_id="user-a")
        self.assertEqual(result["filename"], "audit.txt")
        self.assertEqual(result["sha256"], result["id"])
        self.assertTrue(all(k.startswith(fk.PREFIX + "users/") for k in self.blob.data))
        self.assertEqual(len(fk.search_files(owner_id="user-a", query="authorization")), 1)
        self.assertEqual(fk.search_files(owner_id="user-b", query="authorization"), [])

    def test_image_uses_vision_and_translation_adapters(self):
        vision = lambda data, mime: "A screenshot showing an authorization error"
        translate = lambda text: "Translated: " + text
        result = fk.ingest_file(data=b"fake-image-bytes", filename="screen.png",
                                mime_type="image/png", owner_id="user-a",
                                vision=vision, translator=translate)
        self.assertIn("authorization error", result["image_description"])
        self.assertTrue(result["translation"].startswith("Translated:"))

    def test_rejects_unsupported_type_and_missing_owner(self):
        with self.assertRaises(ValueError):
            fk.ingest_file(data=b"x", filename="x.exe", mime_type="application/octet-stream",
                           owner_id="user-a")
        with self.assertRaises(ValueError):
            fk.ingest_file(data=b"x", filename="x.txt", mime_type="text/plain", owner_id="")

    def test_rejects_empty_and_oversized_payload(self):
        with self.assertRaises(ValueError):
            fk.ingest_file(data=b"", filename="x.txt", mime_type="text/plain", owner_id="user-a")
        with patch.object(fk, "MAX_FILE_BYTES", 2):
            with self.assertRaises(ValueError):
                fk.ingest_file(data=b"123", filename="x.txt", mime_type="text/plain", owner_id="user-a")


if __name__ == "__main__":
    unittest.main()
