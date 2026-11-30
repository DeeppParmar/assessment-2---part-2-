import os
from typing import Literal
from fastapi import Depends, FastAPI, Header, HTTPException
from pydantic import BaseModel, Field

from .calculations import (
    calculate_fee,
    calculate_interest,
    calculate_statement,
    reconcile_batches,
)
from .risk_engine import ADVISORY_TEXT, evaluate_risk

RISK_SERVICE_TOKEN = os.getenv("RISK_SERVICE_TOKEN", "dev_risk_service_token_32_chars_min")

app = FastAPI(title="FinCore Risk & Financial Calculations", version="1.0.0")


def verify_service_token(x_service_token: str | None = Header(default=None)) -> None:
    if not x_service_token or x_service_token != RISK_SERVICE_TOKEN:
        raise HTTPException(status_code=401, detail={"code": "UNAUTHORIZED", "message": "Invalid service token"})


class FeeRequest(BaseModel):
    amount: str
    rate_bps: int = Field(default=25, ge=0, le=10000)
    min_fee: str = "0.5000"
    max_fee: str = "50.0000"


class InterestRequest(BaseModel):
    principal: str
    annual_rate_pct: str
    days: int = Field(ge=0)


class StatementEntry(BaseModel):
    direction: Literal["CREDIT", "DEBIT"]
    amount: str


class StatementRequest(BaseModel):
    opening_balance: str
    entries: list[StatementEntry]


class ReconRecord(BaseModel):
    id: str
    amount: str


class ReconcileRequest(BaseModel):
    internal_records: list[ReconRecord]
    provider_records: list[ReconRecord]


class RiskScoreRequest(BaseModel):
    user_id: str
    amount: str
    currency: str = "USD"
    is_new_beneficiary: bool = False
    recent_tx_count_1h: int = Field(default=1, ge=0)
    avg_amount_30d: str = "0.0000"


@app.get("/health")
def health() -> dict:
    return {"status": "ok", "service": "fincore-risk"}


@app.post("/calc/fee", dependencies=[Depends(verify_service_token)])
def calc_fee(req: FeeRequest) -> dict:
    try:
        return calculate_fee(req.amount, req.rate_bps, req.min_fee, req.max_fee)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail={"code": "VALIDATION_ERROR", "message": str(exc)}) from exc


@app.post("/calc/interest", dependencies=[Depends(verify_service_token)])
def calc_interest(req: InterestRequest) -> dict:
    try:
        return calculate_interest(req.principal, req.annual_rate_pct, req.days)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail={"code": "VALIDATION_ERROR", "message": str(exc)}) from exc


@app.post("/calc/statement", dependencies=[Depends(verify_service_token)])
def calc_statement(req: StatementRequest) -> dict:
    try:
        return calculate_statement(req.opening_balance, [e.model_dump() for e in req.entries])
    except ValueError as exc:
        raise HTTPException(status_code=400, detail={"code": "VALIDATION_ERROR", "message": str(exc)}) from exc


@app.post("/calc/reconcile", dependencies=[Depends(verify_service_token)])
def calc_reconcile(req: ReconcileRequest) -> dict:
    try:
        return reconcile_batches(
            [r.model_dump() for r in req.internal_records],
            [r.model_dump() for r in req.provider_records],
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail={"code": "VALIDATION_ERROR", "message": str(exc)}) from exc


@app.post("/risk/score", dependencies=[Depends(verify_service_token)])
def risk_score(req: RiskScoreRequest) -> dict:
    try:
        return evaluate_risk(
            req.user_id,
            req.amount,
            req.currency,
            req.is_new_beneficiary,
            req.recent_tx_count_1h,
            req.avg_amount_30d,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail={"code": "VALIDATION_ERROR", "message": str(exc)}) from exc


@app.post("/risk/report", dependencies=[Depends(verify_service_token)])
def risk_report(items: list[RiskScoreRequest]) -> dict:
    try:
        results = [
            evaluate_risk(i.user_id, i.amount, i.currency, i.is_new_beneficiary, i.recent_tx_count_1h, i.avg_amount_30d)
            for i in items
        ]
        high_count = sum(1 for r in results if r["risk_level"] == "HIGH")
        return {
            "total_evaluated": len(results),
            "high_risk_count": high_count,
            "advisory": ADVISORY_TEXT,
            "results": results,
        }
    except ValueError as exc:
        raise HTTPException(status_code=400, detail={"code": "VALIDATION_ERROR", "message": str(exc)}) from exc
