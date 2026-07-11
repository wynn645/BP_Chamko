#!/bin/bash

START_DATE=""
END_DATE=""
SHOW_HELP=0
OUTPUT_FILE="jobs.csv"
BATCH_SIZE=6000

SACCT_FORMAT="AllocCPUS,AllocNodes,AveCPU,AveRSS,CPUTime,Elapsed,Start,End,JobID,JobName,MaxRSS,Partition,ReqMem,AllocTres,TRESUsageInMax,TRESUsageInTot,SystemCPU,UserCPU,TotalCPU,User,NTasks,MaxDiskRead,MaxDiskWrite,MaxPages"

while getopts "s:e:h" opt; do
    case $opt in
        s) START_DATE="$OPTARG" ;;
        e) END_DATE="$OPTARG" ;;
        h) SHOW_HELP=1 ;;
        \?) echo "Neznámy parameter: -$OPTARG" >&2; exit 1 ;;
    esac
done

if [[ $SHOW_HELP -eq 1 ]]; then
    echo "Použitie: $0 -s <start_date> -e <end_date>"
    echo "  -s   Začiatok obdobia (napr. 2024-01-01)"
    echo "  -e   Koniec obdobia (napr. 2024-01-31)"
    echo "  -h   Zobraziť túto nápovedu"
    exit 0
fi

if [[ -z "$START_DATE" || -z "$END_DATE" ]]; then
    echo "Chyba: Musíš zadať -s <start_date> a -e <end_date>" >&2
    exit 1
fi

echo "Načítavam zoznam dokončených jobov za obdobie $START_DATE – $END_DATE..."

JOB_IDS_CSV=$(sacct -a --format=JobID --state=COMPLETED -S "$START_DATE" -E "$END_DATE" --noheader \
    | awk -F";" '!/\./ {print $1}' | sort -u | paste -sd, | tr -d '[:space:]')

if [[ -z "$JOB_IDS_CSV" ]]; then
    echo "Pre zadané obdobie neboli nájdené žiadne dokončené joby." >&2
    exit 0
fi

IFS=',' read -r -a JOB_ARRAY <<< "$JOB_IDS_CSV"
total=${#JOB_ARRAY[@]}
echo "Počet nájdených jobov: $total"

> "$OUTPUT_FILE"

start=0
batch_num=1

while [ $start -lt $total ]; do
    slice=("${JOB_ARRAY[@]:start:BATCH_SIZE}")
    JOBS_BATCH=$(IFS=, ; echo "${slice[*]}")
    end=$((start + ${#slice[@]} - 1))

    echo "Spracovanie dávky $batch_num (záznamy $start – $end z $total)..."

    if [ $batch_num -eq 1 ]; then
        sacct -a \
            --jobs="$JOBS_BATCH" \
            --format="$SACCT_FORMAT" \
            --parsable2 \
            --state=COMPLETED >> "$OUTPUT_FILE"
    else
        sacct -a \
            --jobs="$JOBS_BATCH" \
            --format="$SACCT_FORMAT" \
            --parsable2 \
            --state=COMPLETED \
            --noheader >> "$OUTPUT_FILE"
    fi

    batch_num=$((batch_num + 1))
    start=$((start + BATCH_SIZE))
done

  echo "Export dokončený. Výstupný súbor: $OUTPUT_FILE"