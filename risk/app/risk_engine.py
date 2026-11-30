from decimal import Decimal
from .calculations import to_decimal

ADVISORY_TEXT = "decision support, not proof of fraud"


def evaluate_risk(
    user_id: str,
    amount_str: str,
    currency: str,
    is_new_beneficiary: bool,
    recent_tx_count_1h: int,
    avg_amount_30d_str: str,
) -> dict:
    amount = to_decimal(amount_str)
    avg_30d = to_decimal(avg_amount_30d_str)
    if amount <= 0:
        raise ValueError("Amount must be positive")

    score = Decimal("0")
    flags: list[str] = []

    if recent_tx_count_1h >= 5:
        score += Decimal("35")
        flags.append("HIGH_VELOCITY_1H")

    if avg_30d > 0 and amount >= avg_30d * Decimal("3"):
        score += Decimal("25")
        flags.append("AMOUNT_OUTLIER_3X")

    if amount >= Decimal("500") and (amount % Decimal("100")) == Decimal("0"):
        score += Decimal("15")
        flags.append("ROUND_AMOUNT_PATTERN")

    if is_new_beneficiary and amount >= Decimal("1000"):
        score += Decimal("30")
        flags.append("NEW_BENEFICIARY_LARGE_TRANSFER")

    capped = min(Decimal("100"), score)
    if capped >= Decimal("60"):
        level = "HIGH"
    elif capped >= Decimal("30"):
        level = "MEDIUM"
    else:
        level = "LOW"

    return {
        "user_id": user_id,
        "currency": currency,
        "score": float(capped),
        "risk_level": level,
        "flags": flags,
        "advisory": ADVISORY_TEXT,
    }
