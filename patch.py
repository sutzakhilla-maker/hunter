from pathlib import Path


def swap(path, old, new):
    p = Path(path)
    text = p.read_text()
    assert text.count(old) == 1, (path, old)
    p.write_text(text.replace(old, new))


CHAT = "web/app/api/chat/route.ts"
imp = 'import { hasSession } from "../../../lib/auth";'
swap(CHAT, imp, imp + '\nimport { askProvider, requestedProvider } from "../../../lib/models";')
anchor = "    const selfInspection ="
swap(CHAT, anchor, r'''    const provider = requestedProvider(lastUser);
    if (provider) {
      emit("Asking the other model...");
      const reply = await askProvider(provider, SYSTEM, messages);
      let savedConversationId = conversationId;
      try { savedConversationId = await saveExchange(conversationId, lastUser, reply); } catch { /* History is optional here. */ }
      return NextResponse.json({ reply, conversationId: savedConversationId });
    }
''' + anchor)
swap("engine/hunt.py", "from progress import report as progress\n", "from progress import report as progress\nfrom reviewer import second_opinion\n")
swap("engine/hunt.py", 'check = call(docs("SKEPTIC.md", "SAFETY.md"),', 'check = second_opinion(call, docs("SKEPTIC.md", "SAFETY.md"),')
