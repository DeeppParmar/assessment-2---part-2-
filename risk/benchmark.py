import json
import time
from app.calculations import calculate_fee
from app.risk_engine import evaluate_risk


def run_benchmark(iterations: int = 10000) -> None:
    sample_fee_in = {"amount_str": "1234.5678", "rate_bps": 25, "min_fee_str": "0.5000", "max_fee_str": "50.0000"}
    sample_risk_in = {
        "user_id": "10000000-0000-4000-8000-000000000001",
        "amount_str": "1500.0000",
        "currency": "USD",
        "is_new_beneficiary": True,
        "recent_tx_count_1h": 6,
        "avg_amount_30d_str": "200.0000",
    }

    t0 = time.perf_counter()
    for _ in range(iterations):
        calculate_fee(**sample_fee_in)
        evaluate_risk(**sample_risk_in)
    elapsed = time.perf_counter() - t0

    print("=== FinCore Risk & Decimal Calculation Benchmark ===")
    print(f"Iterations: {iterations} pairs | Elapsed: {elapsed:.4f}s | Rate: {iterations / elapsed:.0f} ops/sec")
    print("Sample Fee I/O:", json.dumps({"in": sample_fee_in, "out": calculate_fee(**sample_fee_in)}))
    print("Sample Risk I/O:", json.dumps({"in": sample_risk_in, "out": evaluate_risk(**sample_risk_in)}))


if __name__ == "__main__":
    run_benchmark()
