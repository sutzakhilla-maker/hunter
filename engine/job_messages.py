"""Durable operator follow-ups for paused/resumed native Hunter audits."""
from __future__ import annotations

import os
import re
from datetime import datetime, timezone

import requests

_disabled = False
_warned = False


def poll_job_messages(job_id: str | None) -> list[dict]:
    global _disabled, _warned
    if _disabled or not job_id or not re.fullmatch(r"[0-9a-f-]{36}", str(job_id), re.I):
        return []
    base = (os.getenv("SUPABASE_URL") or "").rstrip("/")
    key = os.getenv("SUPABASE_SERVICE_ROLE_KEY") or ""
    if not base or not key:
        _disabled = True
        return []
    headers = {
        "apikey": key,
        "Authorization": "Bearer " + key,
        "Content-Type": "application/json",
        "Prefer": "return=representation",
    }
    try:
        response = requests.get(
            base + "/rest/v1/hunter_job_messages",
            params={"job_id": "eq." + str(job_id), "status": "eq.queued",
                    "select": "id,content", "order": "created_at.asc", "limit": "20"},
            headers=headers, timeout=5,
        )
        if response.status_code == 404:
            _disabled = True
            print("Native job follow-ups unavailable: apply hunter_job_messages migration.")
            return []
        response.raise_for_status()
        rows = response.json()
        return [
            {"id": str(row.get("id")), "content": str(row.get("content") or "").strip()[:4000]}
            for row in rows if isinstance(rows, list) and row.get("id") and str(row.get("content") or "").strip()
        ]
    except Exception as exc:
        if not _warned:
            print("Native job follow-up polling temporarily unavailable:", str(exc)[:200])
            _warned = True
        return []


def acknowledge_job_messages(message_ids: list[str]) -> None:
    global _warned
    base = (os.getenv("SUPABASE_URL") or "").rstrip("/")
    key = os.getenv("SUPABASE_SERVICE_ROLE_KEY") or ""
    if not base or not key:
        return
    headers = {
        "apikey": key, "Authorization": "Bearer " + key,
        "Content-Type": "application/json", "Prefer": "return=representation",
    }
    for message_id in message_ids:
        try:
            response = requests.patch(
                base + "/rest/v1/hunter_job_messages",
                params={"id": "eq." + str(message_id), "status": "eq.queued"},
                headers=headers,
                json={"status": "consumed", "consumed_at": datetime.now(timezone.utc).isoformat()},
                timeout=5,
            )
            response.raise_for_status()
        except Exception as exc:
            if not _warned:
                print("Native job follow-up acknowledgement temporarily unavailable:", str(exc)[:200])
                _warned = True
