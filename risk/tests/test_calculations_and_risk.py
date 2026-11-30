from fastapi.testclient import TestClient
from app.calculations import calculate_fee, calculate_interest, calculate_statement, reconcile_batches
from app.main import RISK_SERVICE_TOKEN, app
from app.risk_engine import ADVISORY_TEXT

client = TestClient(app)
AUTH_HEADER = {"X-Service-Token": RISK_SERVICE_TOKEN}


def test_health_ok():
    res = client.get("/health")
    assert res.status_code == 200
    assert res.json()["status"] == "ok"


def test_fee_round_half_even_boundaries():
    # 0.00005 -> rounds to even (0.0000) when un-capped; test with min_fee=0
    r1 = calculate_fee("0.0200", rate_bps=25, min_fee_str="0.0000", max_fee_str="50.0000")
    assert r1["fee"] == "0.0000"  # 0.02 * 0.0025 = 0.00005 -> 0.0000 (even)
    r2 = calculate_fee("0.0600", rate_bps=25, min_fee_str="0.0000", max_fee_str="50.0000")
    assert r2["fee"] == "0.0002"  # 0.06 * 0.0025 = 0.00015 -> 0.0002 (even)
    # Min/max fee caps
    assert calculate_fee("10.0000")["fee"] == "0.5000"
    assert calculate_fee("100000.0000")["fee"] == "50.0000"


def test_interest_and_statement():
    intr = calculate_interest("10000.0000", "3.65", 10)
    assert intr["interest"] == "10.0000"
    assert intr["total"] == "10010.0000"

    stmt = calculate_statement(
        "100.0000",
        [{"direction": "CREDIT", "amount": "50.2500"}, {"direction": "DEBIT", "amount": "20.1250"}],
    )
    assert stmt["closing_balance"] == "130.1250"
    assert stmt["entry_count"] == 2


def test_reconciliation_mismatches():
    res = reconcile_batches(
        [{"id": "tx1", "amount": "10.0000"}, {"id": "tx2", "amount": "20.0000"}],
        [{"id": "tx1", "amount": "10.0000"}, {"id": "tx2", "amount": "19.5000"}, {"id": "tx3", "amount": "5.0000"}],
    )
    assert len(res["matched"]) == 1
    assert len(res["mismatches"]) == 1
    assert len(res["missing_internal"]) == 1


def test_risk_scoring_success_and_advisory():
    res = client.post(
        "/risk/score",
        headers=AUTH_HEADER,
        json={
            "user_id": "u1",
            "amount": "1500.0000",
            "currency": "USD",
            "is_new_beneficiary": True,
            "recent_tx_count_1h": 6,
            "avg_amount_30d": "100.0000",
        },
    )
    assert res.status_code == 200
    data = res.json()
    assert data["risk_level"] == "HIGH"
    assert data["advisory"] == ADVISORY_TEXT
    assert "HIGH_VELOCITY_1H" in data["flags"]
    assert "NEW_BENEFICIARY_LARGE_TRANSFER" in data["flags"]


def test_risk_authz_and_invalid_input():
    unauth = client.post("/risk/score", json={"user_id": "u1", "amount": "10.0000"})
    assert unauth.status_code == 401

    bad = client.post("/calc/fee", headers=AUTH_HEADER, json={"amount": "-5.00"})
    assert bad.status_code == 400
