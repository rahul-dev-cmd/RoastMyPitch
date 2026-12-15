from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

NO_EVIDENCE_MESSAGE = "unsupported / no evidence found"
ToolStatus = Literal["ok", "unsupported_no_evidence", "error"]


def _require_non_empty_text(value: str) -> str:
    cleaned = value.strip()
    if not cleaned:
        raise ValueError("Must be a non-empty string.")
    return cleaned


class WebSearchInput(BaseModel):
    """Input schema for web_search."""

    model_config = ConfigDict(extra="forbid")

    query: str = Field(
        ...,
        min_length=2,
        max_length=300,
        description="Short search query string to verify a claim or fact.",
    )

    @field_validator("query")
    @classmethod
    def _clean_query(cls, v: str) -> str:
        return _require_non_empty_text(v)


class ResearchCompetitorsInput(BaseModel):
    """Input schema for research_competitors."""

    model_config = ConfigDict(extra="forbid")

    startup_description: str = Field(
        ...,
        min_length=5,
        max_length=300,
        description="One-sentence description of what the startup builds and who it serves.",
    )

    @field_validator("startup_description")
    @classmethod
    def _clean_description(cls, v: str) -> str:
        return _require_non_empty_text(v)


class ResearchMarketInput(BaseModel):
    """Input schema for research_market."""

    model_config = ConfigDict(extra="forbid")

    industry: str = Field(
        ...,
        min_length=2,
        max_length=150,
        description="Target industry or market category (e.g., 'B2B AI coding tools').",
    )
    region: str = Field(
        default="Global",
        min_length=2,
        max_length=100,
        description="Target geography (e.g., 'US', 'India', 'Europe', or 'Global').",
    )

    @field_validator("industry", "region")
    @classmethod
    def _clean_fields(cls, v: str) -> str:
        return _require_non_empty_text(v)


class FinancialCheckInput(BaseModel):
    """Input schema for financial_check."""

    model_config = ConfigDict(extra="forbid")

    revenue: float = Field(
        ...,
        ge=0.0,
        description="Starting monthly revenue in USD (must be >= 0).",
    )
    costs: float = Field(
        ...,
        ge=0.0,
        description="Monthly operating costs in USD (must be >= 0).",
    )
    growth_rate: float = Field(
        ...,
        ge=-100.0,
        le=1000.0,
        description="Monthly revenue growth rate as a percentage (e.g., 15 means 15% per month).",
    )
    months: int = Field(
        ...,
        ge=1,
        le=60,
        description="Number of months to project (integer from 1 to 60).",
    )
    starting_cash: float = Field(
        default=0.0,
        ge=0.0,
        description="Optional cash reserve in USD to calculate runway (default 0).",
    )


class WebSearchItem(BaseModel):
    """Single Tavily web search hit."""

    title: str
    url: str
    snippet: str


class WebSearchOutput(BaseModel):
    """Output schema for web_search."""

    status: ToolStatus
    query: str
    results: list[WebSearchItem] = Field(default_factory=list)
    message: str = ""


class CompetitorItem(BaseModel):
    """Single verified competitor derived from a real search result."""

    name: str
    url: str
    description: str
    source_url: str


class CompetitorResearchOutput(BaseModel):
    """Output schema for research_competitors."""

    status: ToolStatus
    startup_description: str
    competitors: list[CompetitorItem] = Field(default_factory=list)
    message: str = ""


class MarketFindingItem(BaseModel):
    """Single grounded market size or demand finding."""

    title: str
    finding: str
    source_url: str
    has_numeric_signal: bool = False


class MarketResearchOutput(BaseModel):
    """Output schema for research_market."""

    status: ToolStatus
    industry: str
    region: str
    findings: list[MarketFindingItem] = Field(default_factory=list)
    message: str = ""


class MonthlyProjection(BaseModel):
    """Single month row in financial_check projections."""

    month: int
    revenue: float
    costs: float
    net_cash_flow: float
    monthly_burn: float
    cumulative_net: float
    ending_cash: float | None = None


class FinancialCheckOutput(BaseModel):
    """Output schema for financial_check."""

    status: ToolStatus
    assumptions: dict[str, float | int]
    initial_monthly_burn: float
    ending_monthly_revenue: float
    total_burn_over_period: float
    peak_capital_needed: float
    break_even_month: int | None
    runway_months: float | None
    runway_status: str
    flags: list[str] = Field(default_factory=list)
    monthly_projections: list[MonthlyProjection] = Field(default_factory=list)
    message: str = ""


class ToolErrorRecord(BaseModel):
    """Structured non-fatal tool error recorded during agent execution."""

    tool_name: str
    error_type: str
    message: str
    raw_args: dict[str, Any] | None = None


class EvidenceReport(BaseModel):
    """Structured evidence report returned by run_tool_agent(pitch_text)."""

    pitch_text: str
    status: Literal["ok", "partial", "error"]
    tools_called: list[str] = Field(default_factory=list)
    web_searches: list[WebSearchOutput] = Field(default_factory=list)
    competitor_research: list[CompetitorResearchOutput] = Field(default_factory=list)
    market_research: list[MarketResearchOutput] = Field(default_factory=list)
    financial_checks: list[FinancialCheckOutput] = Field(default_factory=list)
    source_urls: list[str] = Field(default_factory=list)
    unsupported_gaps: list[str] = Field(default_factory=list)
    errors: list[ToolErrorRecord] = Field(default_factory=list)
    agent_summary: str = ""
