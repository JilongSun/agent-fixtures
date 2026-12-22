"""Deterministic Deep Agents graph for local host integration tests."""

from deepagents import create_deep_agent
from langchain_core.language_models.chat_models import BaseChatModel
from langchain_core.messages import AIMessage, HumanMessage
from langchain_core.outputs import ChatGeneration, ChatResult


class FixtureChatModel(BaseChatModel):
    """Echo user text and the preceding turn without calling a model provider."""

    @property
    def _llm_type(self) -> str:
        return "deepagents-fixture"

    def bind_tools(self, tools, *, tool_choice=None, **kwargs):
        # Deep Agents registers its built-in tools; this fixture never calls them.
        return self

    def _generate(self, messages, stop=None, run_manager=None, **kwargs) -> ChatResult:
        turns = [message.text for message in messages if isinstance(message, HumanMessage)]
        reply = "fixture: send a text message"
        if turns and turns[-1]:
            reply = f"fixture: {turns[-1]}"
            if len(turns) > 1:
                reply += f"; previous: {turns[-2]}"
        return ChatResult(generations=[ChatGeneration(message=AIMessage(content=reply))])


agent = create_deep_agent(model=FixtureChatModel())
