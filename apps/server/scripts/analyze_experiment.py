import os
import glob
import json
import csv
import numpy as np
import matplotlib.pyplot as plt

# Paths
base_dir = os.path.dirname(os.path.dirname(os.path.abspath(__file__))) # This is apps/server
traces_dir = os.path.join(base_dir, '..', 'traces')
assets_dir = os.path.join(base_dir, '..', 'report-assets')

os.makedirs(assets_dir, exist_ok=True)

# These must match MODEL_CONFIG.experimentArms keys from models.ts
VALID_ARMS = {'cfg_A_512', 'cfg_B_1024', 'cfg_C_1536'}

def main():
    trace_files = glob.glob(os.path.join(traces_dir, '*.jsonl'))
    
    traces = []
    total_lines = 0
    
    for tf in trace_files:
        with open(tf, 'r', encoding='utf-8') as f:
            for line in f:
                if not line.strip(): continue
                total_lines += 1
                try:
                    data = json.loads(line)
                    if data.get('config_id') in VALID_ARMS:
                        traces.append(data)
                except json.JSONDecodeError:
                    pass
                    
    print(f"Scanned {total_lines} total trace lines across {len(trace_files)} files.")
    print(f"Found {len(traces)} experiment traces matching arms: {', '.join(VALID_ARMS)}\n")
    
    if not traces:
        print("No valid experiment traces found. Exiting.")
        return

    # Aggregate by arm
    arms_data = {arm: [] for arm in VALID_ARMS}
    for t in traces:
        arms_data[t['config_id']].append(t)
        
    results = {}
    
    print(f"{'Arm':<15} | {'N':<5} | {'p50 (ms)':<10} | {'p95 (ms)':<10} | {'Mean Tokens':<12} | {'Mean Cost':<10} | {'DAR':<6}")
    print("-" * 80)
    
    csv_rows = [['Arm', 'N', 'p50_e2e_ms', 'p95_e2e_ms', 'Mean_Tokens', 'Mean_Cost_USD', 'DAR']]
    
    for arm, arm_traces in arms_data.items():
        if not arm_traces:
            continue
            
        N = len(arm_traces)
        latencies = sorted([t.get('latency_ms', {}).get('e2e', 0) for t in arm_traces])
        tokens = [t.get('tokens', {}).get('total', 0) for t in arm_traces]
        costs = [t.get('cost_usd', 0.0) for t in arm_traces]
        
        p50 = np.percentile(latencies, 50) if latencies else 0
        p95 = np.percentile(latencies, 95) if latencies else 0
        mean_tokens = np.mean(tokens) if tokens else 0
        mean_cost = np.mean(costs) if costs else 0
        
        # DAR = accepted / (accepted + discarded)
        # We ignore 'auto_accepted' which is used by headless automated runs.
        accepted = sum(1 for t in arm_traces if t.get('outcome') == 'accepted')
        discarded = sum(1 for t in arm_traces if t.get('outcome') == 'discarded')
        dar_denom = accepted + discarded
        
        # If no manual review happened for this arm, we just put N/A or 0.0
        # Let's set it to string 'N/A' if denom is 0 so it's clear it wasn't manually reviewed.
        dar = (accepted / dar_denom) if dar_denom > 0 else 0.0
        dar_display = f"{dar*100:5.1f}%" if dar_denom > 0 else "N/A  "
        
        results[arm] = {
            'N': N,
            'p50': p50,
            'p95': p95,
            'mean_tokens': mean_tokens,
            'mean_cost': mean_cost,
            'dar': dar
        }
        
        print(f"{arm:<15} | {N:<5} | {p50:<10.2f} | {p95:<10.2f} | {mean_tokens:<12.1f} | ${mean_cost:<9.6f} | {dar_display}")
        
        # In CSV, we can write the raw dar float if it exists, or empty string/N/A if not
        dar_csv = round(dar, 4) if dar_denom > 0 else 'N/A'
        csv_rows.append([arm, N, round(p50, 2), round(p95, 2), round(mean_tokens, 1), round(mean_cost, 6), dar_csv])
        
    # Write CSV
    csv_path = os.path.join(assets_dir, 'experiment-summary.csv')
    with open(csv_path, 'w', newline='', encoding='utf-8') as f:
        writer = csv.writer(f)
        writer.writerows(csv_rows)
    print(f"\nWritten summary CSV to {csv_path}")
    
    # Generate Bar Chart for p95 latency
    # Why p95? It's the most critical metric for user experience in real-time interactions,
    # and directly shows the impact of higher resolutions on tail latency.
    arms = list(results.keys())
    p95_vals = [results[a]['p95'] for a in arms]
    
    plt.figure(figsize=(8, 6))
    bars = plt.bar(arms, p95_vals, color=['#3D5A80', '#98C1D9', '#E0A458'])
    plt.title('P95 End-to-End Latency by Config Arm')
    plt.ylabel('Latency (ms)')
    plt.xlabel('Experiment Arm')
    
    # Add value labels
    for bar in bars:
        yval = bar.get_height()
        plt.text(bar.get_x() + bar.get_width()/2, yval + 50, f'{yval:.0f}ms', ha='center', va='bottom')
        
    chart_path = os.path.join(assets_dir, 'p95-latency-by-arm.png')
    plt.savefig(chart_path, bbox_inches='tight', dpi=300)
    print(f"Generated chart saved to {chart_path}")

if __name__ == '__main__':
    main()
