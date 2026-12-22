"""Deep Agents graph for local host integration tests."""

import os

from deepagents import create_deep_agent
from langchain_core.language_models.chat_models import BaseChatModel
from langchain_core.messages import AIMessage, HumanMessage
from langchain_core.outputs import ChatGeneration, ChatResult
from langchain_openai import ChatOpenAI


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


def build_model() -> BaseChatModel:
    provider = (os.environ.get("DEEPAGENTS_PROVIDER") or "fixture").strip().lower()
    if provider == "fixture":
        return FixtureChatModel()
    if provider != "openai":
        raise ValueError(
            f"unsupported DEEPAGENTS_PROVIDER {provider!r} (expected 'fixture' or 'openai')"
        )

    values = {
        "DEEPAGENTS_BASE_URL": (os.environ.get("DEEPAGENTS_BASE_URL") or "").strip(),
        "DEEPAGENTS_MODEL": (os.environ.get("DEEPAGENTS_MODEL") or "").strip(),
        "DEEPAGENTS_API_KEY": (os.environ.get("DEEPAGENTS_API_KEY") or "").strip(),
    }
    missing = [name for name, value in values.items() if not value]
    if missing:
        raise ValueError(f"DEEPAGENTS_PROVIDER=openai requires {', '.join(missing)}")

    return ChatOpenAI(
        model=values["DEEPAGENTS_MODEL"],
        base_url=values["DEEPAGENTS_BASE_URL"],
        api_key=values["DEEPAGENTS_API_KEY"],
    )


agent = create_deep_agent(model=build_model())
