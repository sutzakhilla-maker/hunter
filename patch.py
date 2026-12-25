from pathlib import Path

p = Path("web/app/api/chat/route.ts")
text = p.read_text()
anchor = "    const selfInspection ="
imp = 'import { hasSession } from "../../../lib/auth";'
assert text.count(anchor) == 1 and text.count(imp) == 1
text = text.replace(imp, imp + '\nimport { wakeCodespace } from "../../../lib/codespace";')
text = text.replace(anchor, r'''    if (/^\s*(?:hunter[,\s]+)?(?:start\s+work(?:ing)?|wake\s*up)\s*[.!]*\s*$/i.test(lastUser)) {
      emit("Waking the Codespace...");
      const reply = await wakeCodespace();
      let savedConversationId = conversationId;
      try { savedConversationId = await saveExchange(conversationId, lastUser, reply); } catch { /* History is optional here. */ }
      return NextResponse.json({ reply, conversationId: savedConversationId });
    }
''' + anchor)
p.write_text(text)
