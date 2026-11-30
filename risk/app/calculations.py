from decimal import Decimal, ROUND_HALF_EVEN, InvalidOperation
from typing import Iterable

QUANT = Decimal("0.0001")


def to_decimal(value: str | Decimal) -> Decimal:
    if isinstance(value, float):
        raise ValueError("Binary floats are forbidden for financial values; pass a decimal string")
    try:
        d = Decimal(str(value))
    except InvalidOperation as exc:
        raise ValueError(f"Invalid decimal value: {value}") from exc
    if not d.is_finite():
        raise ValueError("Non-finite decimal value")
    return d


def fmt(d: Decimal) -> str:
    return str(d.quantize(QUANT, rounding=ROUND_HALF_EVEN))


def calculate_fee(
    amount_str: str,
    rate_bps: int = 25,
    min_fee_str: str = "0.5000",
    max_fee_str: str = "50.0000",
) -> dict[str, str]:
    amount = to_decimal(amount_str)
    if amount <= Decimal("0"):
        raise ValueError("Amount must be positive")
    if rate_bps < 0 or rate_bps > 10000:
        raise ValueError("rate_bps must be between 0 and 10000")
    min_fee = to_decimal(min_fee_str)
    max_fee = to_decimal(max_fee_str)
    if min_fee < 0 or max_fee < min_fee:
        raise ValueError("Invalid min/max fee bounds")

    raw_fee = (amount * Decimal(rate_bps) / Decimal(10000)).quantize(QUANT, rounding=ROUND_HALF_EVEN)
    fee = max(min_fee, min(max_fee, raw_fee))
    net = (amount - fee).quantize(QUANT, rounding=ROUND_HALF_EVEN)
    return {"gross": fmt(amount), "fee": fmt(fee), "net": fmt(net)}


def calculate_interest(principal_str: str, annual_rate_pct_str: str, days: int) -> dict[str, str]:
    principal = to_decimal(principal_str)
    rate_pct = to_decimal(annual_rate_pct_str)
    if principal < 0 or rate_pct < 0 or days < 0:
        raise ValueError("Principal, rate, and days must be non-negative")
    interest = (principal * (rate_pct / Decimal(100)) * Decimal(days) / Decimal(365)).quantize(
        QUANT, rounding=ROUND_HALF_EVEN
    )
    total = (principal + interest).quantize(QUANT, rounding=ROUND_HALF_EVEN)
    return {"principal": fmt(principal), "interest": fmt(interest), "total": fmt(total)}


def calculate_statement(opening_str: str, entries: Iterable[dict]) -> dict[str, str | int]:
    opening = to_decimal(opening_str)
    credits = Decimal("0.0000")
    debits = Decimal("0.0000")
    count = 0
    for e in entries:
        amt = to_decimal(e["amount"])
        if amt <= 0:
            raise ValueError("Entry amount must be positive")
        direction = e["direction"]
        if direction == "CREDIT":
            credits += amt
        elif direction == "DEBIT":
            debits += amt
        else:
            raise ValueError(f"Unknown direction: {direction}")
        count += 1
    closing = (opening + credits - debits).quantize(QUANT, rounding=ROUND_HALF_EVEN)
    return {
        "opening_balance": fmt(opening),
        "total_credits": fmt(credits),
        "total_debits": fmt(debits),
        "closing_balance": fmt(closing),
        "entry_count": count,
    }


def reconcile_batches(internal_records: list[dict], provider_records: list[dict]) -> dict:
    internal_map = {r["id"]: to_decimal(r["amount"]) for r in internal_records}
    provider_map = {r["id"]: to_decimal(r["amount"]) for r in provider_records}

    matched = []
    mismatches = []
    missing_provider = []
    missing_internal = []

    for rec_id, int_amt in internal_map.items():
        if rec_id not in provider_map:
            missing_provider.append({"id": rec_id, "internal_amount": fmt(int_amt)})
        elif provider_map[rec_id] != int_amt:
            mismatches.append(
                {
                    "id": rec_id,
                    "internal_amount": fmt(int_amt),
                    "provider_amount": fmt(provider_map[rec_id]),
                }
            )
        else:
            matched.append({"id": rec_id, "amount": fmt(int_amt)})

    for rec_id, prov_amt in provider_map.items():
        if rec_id not in internal_map:
            missing_internal.append({"id": rec_id, "provider_amount": fmt(prov_amt)})

    return {
        "matched": matched,
        "mismatches": mismatches,
        "missing_provider": missing_provider,
        "missing_internal": missing_internal,
    }
