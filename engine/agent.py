import os, sys
from openhands.sdk import LLM, Agent, Conversation, Tool
from openhands.tools.terminal import TerminalTool
from openhands.tools.file_editor import FileEditorTool
from openhands.workspace import DockerWorkspace

llm = LLM(model="deepseek/" + os.getenv("HUNTER_CHAT_MODEL", "deepseek-flash"),
          api_key=os.environ["DEEPSEEK_API_KEY"])
agent = Agent(llm=llm, tools=[Tool(name=TerminalTool.name),
                              Tool(name=FileEditorTool.name)])

with DockerWorkspace(server_image="ghcr.io/openhands/agent-server:latest-python") as ws:
    chat = Conversation(agent=agent, workspace=ws, max_iteration_per_run=30)
    chat.send_message(" ".join(sys.argv[1:]))
    chat.run()
