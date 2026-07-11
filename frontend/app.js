const API = "http://localhost:8000";

let sessionId = null;
let currentTab = "scatter";
let jobsCache = [];
let jobLimit = 100000;

// Stav tabuľky
let tableSortCol = "CPU_Efficiency";
let tableSortAsc = true;
let tablePage = 0;
const PAGE_SIZE = 100;

// DOM elementy
const uploadZone = document.getElementById("upload-zone");
const fileInput = document.getElementById("file-input");
const uploadBtn = document.getElementById("upload-btn");
const applyBtn = document.getElementById("apply-btn");
const statusEl = document.getElementById("upload-status");
const loadingEl = document.getElementById("loading");
const jobDetail = document.getElementById("job-detail");

// Výber súboru kliknutím
fileInput.addEventListener("change", () => {
    if (fileInput.files.length) {
        statusEl.textContent = fileInput.files[0].name;
        statusEl.className = "";
        uploadBtn.disabled = false;
    }
});

// Drag & drop
uploadZone.addEventListener("dragover", e => {
    e.preventDefault();
    uploadZone.classList.add("drag");
});

uploadZone.addEventListener("dragleave", () => {
    uploadZone.classList.remove("drag");
});

uploadZone.addEventListener("drop", e => {
    e.preventDefault();
    uploadZone.classList.remove("drag");
    const f = e.dataTransfer.files[0];
    if (f) {
        fileInput.files = e.dataTransfer.files;
        statusEl.textContent = f.name;
        statusEl.className = "";
        uploadBtn.disabled = false;
    }
});

// Nahranie a spracovanie súboru
uploadBtn.addEventListener("click", async () => {
    const file = fileInput.files[0];
    if (!file) return;

    setLoading(true, "Nahrávam a spracovávam…");
    const fd = new FormData();
    fd.append("file", file);

    try {
        const res = await fetch(`${API}/api/upload`, { method: "POST", body: fd });
        const data = await res.json();
        if (!res.ok) throw new Error(data.detail || "Upload zlyhal");

        sessionId = data.session_id;
        statusEl.textContent = `✓ ${data.total_jobs.toLocaleString()} úloh načítaných`;
        statusEl.className = "ok";
        applyBtn.disabled = false;

        initUsersDropdown(data.users);
        initPartsCheckboxes(data.partitions);
        document.getElementById("f-start").value = data.date_min || "";
        document.getElementById("f-end").value = data.date_max || "";

        await fetchAndRender();
    } catch (e) {
        statusEl.textContent = "✗ " + e.message;
        statusEl.className = "err";
    } finally {
        setLoading(false);
    }
});

applyBtn.addEventListener("click", fetchAndRender);

// Načítanie dát a vykreslenie podľa aktívnej záložky
async function fetchAndRender() {
    if (!sessionId) return;
    setLoading(true, "Načítavam dáta…");

    try {
        const params = buildParams();
        const res = await fetch(`${API}/api/jobs?${params}`);
        const data = await res.json();
        if (!res.ok) throw new Error(data.detail);

        jobsCache = data.jobs;
        updateSummary(data.summary);

        if (currentTab === "scatter") {
            renderScatter(data.jobs);
        } else if (currentTab === "table") {
            tablePage = 0;
            renderTable();
        } else {
            await renderHistogram();
        }
    } catch (e) {
        console.error(e);
    } finally {
        setLoading(false);
    }
}

// Zostavenie URL parametrov pre API
function buildParams() {
    const p = new URLSearchParams({ session_id: sessionId, limit: jobLimit });
    const v = id => document.getElementById(id).value;

    if (v("f-start")) p.set("start_date", v("f-start"));
    if (v("f-end")) p.set("end_date", v("f-end"));

    const users = getSelectedUsers();
    if (users.length) p.set("users", users.join(","));

    const parts = getSelectedParts();
    if (parts.length) p.set("partitions", parts.join(","));

    p.set("min_cpu_eff", v("f-cpu-min"));
    p.set("max_cpu_eff", v("f-cpu-max"));
    p.set("min_mem_eff", v("f-mem-min"));
    p.set("max_mem_eff", v("f-mem-max"));
    p.set("min_elapsed", v("f-el-min"));
    p.set("max_elapsed", v("f-el-max"));
    p.set("min_unused", v("f-un-min"));
    p.set("max_unused", v("f-un-max"));
    p.set("min_cputime", v("f-ct-min"));
    p.set("max_cputime", v("f-ct-max"));
    p.set("min_allocmem", v("f-am-min"));
    p.set("max_allocmem", v("f-am-max"));
    p.set("min_maxmem", v("f-mm-min"));
    p.set("max_maxmem", v("f-mm-max"));

    return p.toString();
}

// Inicializácia dropdown so zoznamom používateľov
function initUsersDropdown(users) {
    const list = document.getElementById("users-list");
    list.innerHTML = users.map(u => `
        <label class="ms-item">
            <input type="checkbox" value="${u}" checked/>
            ${u}
        </label>
    `).join("");
    updateUsersLabel();
}

function getSelectedUsers() {
    return [...document.querySelectorAll("#users-list input:checked")].map(i => i.value);
}

function updateUsersLabel() {
    const total = document.querySelectorAll("#users-list input").length;
    const selected = document.querySelectorAll("#users-list input:checked").length;
    document.getElementById("users-label").textContent =
        selected === 0 ? "Žiadny" :
        selected === total ? "Všetci" :
        `${selected} / ${total} vybraných`;
}

document.getElementById("users-trigger").addEventListener("click", e => {
    e.stopPropagation();
    document.getElementById("users-dropdown").classList.toggle("open");
});

document.addEventListener("click", e => {
    if (!document.getElementById("users-wrap").contains(e.target)) {
        document.getElementById("users-dropdown").classList.remove("open");
    }
});

document.getElementById("users-search").addEventListener("input", e => {
    const q = e.target.value.toLowerCase();
    document.querySelectorAll("#users-list .ms-item").forEach(item => {
        item.classList.toggle("hidden", !item.textContent.trim().toLowerCase().includes(q));
    });
});

document.getElementById("users-all").addEventListener("click", () => {
    document.querySelectorAll("#users-list input").forEach(i => i.checked = true);
    updateUsersLabel();
});

document.getElementById("users-none").addEventListener("click", () => {
    document.querySelectorAll("#users-list input").forEach(i => i.checked = false);
    updateUsersLabel();
});

document.getElementById("users-list").addEventListener("change", updateUsersLabel);

// Inicializácia checkboxov pre partície
function initPartsCheckboxes(parts) {
    const list = document.getElementById("parts-list");
    list.innerHTML = parts.map(p => `
        <label class="cb-item">
            <input type="checkbox" value="${p}" checked/>
            ${p}
        </label>
    `).join("");
}

function getSelectedParts() {
    return [...document.querySelectorAll("#parts-list input:checked")].map(i => i.value);
}

document.getElementById("parts-all").addEventListener("click", () => {
    document.querySelectorAll("#parts-list input").forEach(i => i.checked = true);
});

document.getElementById("parts-none").addEventListener("click", () => {
    document.querySelectorAll("#parts-list input").forEach(i => i.checked = false);
});

// Aktualizácia štatistík v súhrnnom paneli
function updateSummary(s) {
    const fmtNum = (n, decimals = 2) => {
        if (n >= 1000) return (n / 1000).toFixed(1) + "k";
        if (n >= 1) return n.toFixed(decimals);
        if (n === 0) return "0";
        return n.toFixed(decimals);
    };

    const setStat = (id, display, full, unit = "") => {
        const el = document.getElementById(id);
        if (!el) return;
        el.textContent = display + unit;
        el.title = full + unit;
    };

    const jobsDisplay = s.shown_jobs < s.total_jobs
        ? fmtNum(s.shown_jobs, 0) + " / " + fmtNum(s.total_jobs, 0)
        : fmtNum(s.shown_jobs, 0);
    const jobsFull = s.shown_jobs < s.total_jobs
        ? s.shown_jobs + " / " + s.total_jobs
        : s.shown_jobs;

    setStat("s-jobs", jobsDisplay, jobsFull);
    setStat("s-alloc", fmtNum(s.sum_cputime_h), s.sum_cputime_h.toLocaleString(), " h");
    setStat("s-unused", fmtNum(s.sum_unused_h), s.sum_unused_h.toLocaleString(), " h");

    const pct = s.sum_cputime_h > 0 ? (s.sum_unused_h / s.sum_cputime_h * 100) : 0;
    const pctEl = document.getElementById("s-unused-pct");
    pctEl.textContent = fmtNum(pct) + "%";
    pctEl.title = pct.toFixed(4) + "%";
    pctEl.className = "stat-val " + (pct > 50 ? "danger" : pct > 25 ? "warn" : "good");

    const cpuEl = document.getElementById("s-cpu-eff");
    cpuEl.textContent = fmtNum(s.avg_cpu_eff) + "%";
    cpuEl.title = s.avg_cpu_eff + "%";
    cpuEl.className = "stat-val " + effClass(s.avg_cpu_eff);

    const memEl = document.getElementById("s-mem-eff");
    memEl.textContent = fmtNum(s.avg_mem_eff) + "%";
    memEl.title = s.avg_mem_eff + "%";
    memEl.className = "stat-val " + effClass(s.avg_mem_eff);
}

function effClass(v) {
    if (v >= 70) return "good";
    if (v >= 40) return "warn";
    return "danger";
}

// Vykreslenie scatter plotu
function renderScatter(jobs) {
    const xCol = document.getElementById("sc-x").value;
    const yCol = document.getElementById("sc-y").value;
    const colorCol = document.getElementById("sc-color").value;
    const reversed = document.getElementById("sc-reverse").checked;
    const markerSize = parseInt(document.getElementById("sc-size").value);

    const x = jobs.map(j => j[xCol] ?? null);
    const y = jobs.map(j => j[yCol] ?? null);
    const color = jobs.map(j => j[colorCol] ?? null);
    const ids = jobs.map(j => j.JobID);
    const users = jobs.map(j => j.User || "");
    const cpu = jobs.map(j => (j.CPU_Efficiency ?? 0).toFixed(1));
    const mem = jobs.map(j => (j.Memory_Efficiency ?? 0).toFixed(1));

    // Farebná škála – zelená=dobrá, červená=zlá, s možnosťou otočenia
    const colorscale = reversed
        ? [[0, "#f85149"], [0.5, "#d29922"], [1, "#3fb950"]]
        : [[0, "#3fb950"], [0.5, "#d29922"], [1, "#f85149"]];

    const trace = {
        type: "scattergl",
        mode: "markers",
        x,
        y,
        marker: {
            color,
            colorscale,
            showscale: true,
            colorbar: {
                title: { text: colorCol, side: "right" },
                tickfont: { color: "#8b949e", size: 11 }
            },
            size: markerSize,
            opacity: 0.75,
        },
        customdata: ids.map((id, i) => [id, users[i], cpu[i], mem[i]]),
        hovertemplate:
            "<b>%{customdata[0]}</b> · %{customdata[1]}<br>" +
            "CPU_Efficiency: %{customdata[2]}%<br>" +
            "Memory_Efficiency: %{customdata[3]}%<br>" +
            `${xCol}: %{x:.2f}<br>` +
            `${yCol}: %{y:.2f}<extra></extra>`,
    };

    const layout = plotLayout(`${xCol} vs ${yCol}`, xCol, yCol);

    // Pre metriky efektivity fixujeme os na 0-100
    const effCols = ["CPU_Efficiency", "Memory_Efficiency"];
    if (effCols.includes(xCol)) layout.xaxis.range = [0, 100];
    if (effCols.includes(yCol)) layout.yaxis.range = [0, 100];

    Plotly.react("chart", [trace], layout, { responsive: true, displaylogo: false });

    document.getElementById("chart").on("plotly_click", e => {
        const pt = e.points[0];
        const job = jobs.find(j => j.JobID === pt.customdata[0]);
        if (job) showDetail(job);
    });
}

// Vykreslenie histogramu
async function renderHistogram() {
    const group = document.getElementById("h-group").value;
    const bin = document.getElementById("h-bin").value;
    const metric = document.getElementById("h-metric").value;

    const p = new URLSearchParams(buildParams());
    p.set("group_by", group);
    p.set("bin_size", bin);
    p.set("metric", metric);
    p.delete("limit");

    const res = await fetch(`${API}/api/histogram?${p}`);
    const data = await res.json();

    const labels = data.map(r => r.Bin);
    const values = data.map(r => r.value);
    const metricLabel = {
        count: "Počet úloh",
        CPUTime_Hours: "Σ CPUTime_Hours",
        Unused_Core_Hours: "Σ Unused_Core_Hours",
        Elapsed_Hours: "Σ Elapsed_Hours"
    }[metric] || metric;

    const trace = {
        type: "bar",
        x: labels,
        y: values,
        marker: { color: "#58a6ff", opacity: 0.8 },
        hovertemplate: "<b>%{x}</b><br>" + metricLabel + ": %{y:,.2f}<extra></extra>",
    };

    const groupLabel = group === "date" ? "Dátum" : group === "user" ? "Používateľ" : "Partícia";
    Plotly.react("chart", [trace], plotLayout(metricLabel + " podľa " + groupLabel, groupLabel, metricLabel), { responsive: true, displaylogo: false });
}

// Spoločné nastavenia layoutu pre Plotly
function plotLayout(title, xtitle, ytitle) {
    return {
        title: { text: title, font: { color: "#e6edf3", size: 14 }, x: 0.04 },
        paper_bgcolor: "#161b22",
        plot_bgcolor: "#0d1117",
        font: { color: "#e6edf3", family: "Inter, system-ui, sans-serif" },
        xaxis: {
            title: { text: xtitle, font: { color: "#8b949e" } },
            gridcolor: "#30363d",
            zerolinecolor: "#30363d",
            tickfont: { color: "#8b949e" }
        },
        yaxis: {
            title: { text: ytitle, font: { color: "#8b949e" } },
            gridcolor: "#30363d",
            zerolinecolor: "#30363d",
            tickfont: { color: "#8b949e" }
        },
        margin: { l: 56, r: 24, t: 48, b: 56 },
    };
}

// Formátovanie číselnej hodnoty pre zobrazenie
function fmtVal(v) {
    if (typeof v !== "number") return v;
    if (Math.abs(v) < 0.01 && v !== 0) return v.toExponential(3);
    return v.toFixed(2);
}

// Prepínanie záložiek v detail draweri
document.querySelectorAll(".detail-tab").forEach(tab => {
    tab.addEventListener("click", () => {
        document.querySelectorAll(".detail-tab").forEach(t => t.classList.remove("active"));
        document.querySelectorAll(".detail-panel").forEach(p => p.classList.remove("active"));
        tab.classList.add("active");
        document.getElementById(`dtab-${tab.dataset.dtab}`).classList.add("active");
    });
});

function makeDetailRows(fields, job) {
    return fields.map(([key, label]) => {
        const v = job[key];
        if (v == null) return "";
        return `<div class="detail-row">
            <span class="detail-key">${label}</span>
            <span class="detail-val" title="${v}">${fmtVal(v)}</span>
        </div>`;
    }).join("");
}

let currentJobId = null;

// Otvorenie detail draweru pre konkrétny job
function showDetail(job) {
    currentJobId = job.JobID;
    document.getElementById("detail-jobid").textContent = "Job " + job.JobID;

    document.querySelectorAll(".detail-tab").forEach((t, i) => t.classList.toggle("active", i === 0));
    document.querySelectorAll(".detail-panel").forEach((p, i) => p.classList.toggle("active", i === 0));

    const overviewFields = [
        ["User", "Používateľ"],
        ["Partition", "Partícia"],
        ["JobName", "Názov"],
        ["Start", "Štart"],
        ["End", "Koniec"],
        ["AllocCPUS", "AllocCPUS"],
        ["AllocNodes", "AllocNodes"],
    ];
    document.getElementById("detail-overview-rows").innerHTML = makeDetailRows(overviewFields, job);

    const resourceFields = [
        ["Elapsed_Hours", "Elapsed_Hours"],
        ["CPUTime_Hours", "CPUTime_Hours"],
        ["TotalCPU_Hours", "TotalCPU_Hours"],
        ["CPU_Efficiency", "CPU efektivita (%)"],
        ["Unused_Core_Hours", "Unused_Core_Hours"],
        ["Memory_Efficiency", "Pamäťová efektivita (%)"],
        ["MaxMem_GB", "MaxMem_GB"],
        ["RequestedMem_GB", "ReqMem_GB"],
        ["AllocMem_GB", "AllocMem_GB"],
    ];
    document.getElementById("detail-resources-rows").innerHTML = makeDetailRows(resourceFields, job);

    // Reset záložky krokov – načítajú sa až po kliknutí
    document.getElementById("steps-loading").style.display = "block";
    document.getElementById("steps-table-wrap").style.display = "none";
    document.getElementById("steps-table-wrap").innerHTML = "";

    jobDetail.classList.add("open");
}

// Lazy načítanie krokov jobu po kliknutí na záložku
document.querySelector('[data-dtab="steps"]').addEventListener("click", async () => {
    if (!currentJobId || !sessionId) return;

    const wrap = document.getElementById("steps-table-wrap");
    if (wrap.innerHTML !== "") return;

    try {
        const res = await fetch(`${API}/api/job/${currentJobId}/steps?session_id=${sessionId}`);
        const data = await res.json();

        if (!data.length) {
            wrap.innerHTML = `<p style="color:var(--muted);font-size:12px;padding:8px 0;">Žiadne kroky nenájdené.</p>`;
        } else {
            const cols = [
                ["Step_Type", "Typ"],
                ["Start", "Štart"],
                ["Elapsed_Hours", "Elapsed_Hours"],
                ["TotalCPU_Hours", "TotalCPU_Hours"],
                ["CPU_Efficiency", "CPU eff %"],
                ["MaxRSS_GB", "MaxRSS_GB"],
                ["AllocMem_GB", "AllocMem_GB"],
                ["AllocCPUs_Step", "AllocCPUs"],
            ];

            const header = cols.map(([, l]) => `<th>${l}</th>`).join("");
            const rows = data.map(step =>
                `<tr>${cols.map(([k]) => {
                    const v = step[k];
                    return `<td title="${v ?? ""}">${v == null ? "—" : fmtVal(v)}</td>`;
                }).join("")}</tr>`
            ).join("");

            wrap.innerHTML = `<table class="steps-table">
                <thead><tr>${header}</tr></thead>
                <tbody>${rows}</tbody>
            </table>`;
        }

        document.getElementById("steps-loading").style.display = "none";
        wrap.style.display = "block";
    } catch (e) {
        document.getElementById("steps-loading").textContent = "Chyba pri načítaní krokov.";
    }
});

document.getElementById("close-detail").addEventListener("click", () => {
    jobDetail.classList.remove("open");
});

// Prepínanie hlavných záložiek (Scatter / Histogram / Zoznam)
document.querySelectorAll(".tab").forEach(tab => {
    tab.addEventListener("click", async () => {
        document.querySelectorAll(".tab").forEach(t => t.classList.remove("active"));
        tab.classList.add("active");
        currentTab = tab.dataset.tab;

        document.getElementById("ctrl-scatter").style.display = currentTab === "scatter" ? "flex" : "none";
        document.getElementById("ctrl-hist").style.display = currentTab === "histogram" ? "flex" : "none";
        document.getElementById("chart").style.display = currentTab !== "table" ? "flex" : "none";
        document.getElementById("table-panel").style.display = currentTab === "table" ? "flex" : "none";
        document.getElementById("limit-bar").style.display = currentTab !== "histogram" ? "flex" : "none";

        if (sessionId) {
            if (currentTab === "scatter") renderScatter(jobsCache);
            else if (currentTab === "table") { tablePage = 0; renderTable(); }
            else await renderHistogram();
        }
    });
});

["sc-x", "sc-y", "sc-color"].forEach(id => {
    document.getElementById(id).addEventListener("change", () => {
        if (sessionId) renderScatter(jobsCache);
    });
});

document.getElementById("sc-reverse").addEventListener("change", () => {
    if (sessionId) renderScatter(jobsCache);
});

const sizeSlider = document.getElementById("sc-size");
const sizeVal = document.getElementById("sc-size-val");
sizeSlider.addEventListener("input", () => {
    sizeVal.textContent = sizeSlider.value;
});
sizeSlider.addEventListener("change", () => {
    if (sessionId) renderScatter(jobsCache);
});

["h-group", "h-bin", "h-metric"].forEach(id => {
    document.getElementById(id).addEventListener("change", async () => {
        document.getElementById("h-bin-group").style.display =
            document.getElementById("h-group").value === "date" ? "flex" : "none";
        if (sessionId) await renderHistogram();
    });
});

// Slider pre maximálny počet úloh
const slider = document.getElementById("job-limit-slider");
const limitVal = document.getElementById("job-limit-val");

slider.addEventListener("input", () => {
    jobLimit = parseInt(slider.value);
    limitVal.textContent = jobLimit.toLocaleString("sk-SK");
});

slider.addEventListener("change", () => {
    if (sessionId) fetchAndRender();
});

// Stĺpce tabuľky úloh
const TABLE_COLS = [
    { key: "JobID", label: "JobID" },
    { key: "User", label: "Používateľ" },
    { key: "Partition", label: "Partícia" },
    { key: "CPU_Efficiency", label: "CPU_Efficiency %" },
    { key: "Memory_Efficiency", label: "Memory_Efficiency %" },
    { key: "Elapsed_Hours", label: "Elapsed_Hours" },
    { key: "Unused_Core_Hours", label: "Unused_Core_Hours" },
    { key: "CPUTime_Hours", label: "CPUTime_Hours" },
    { key: "AllocCPUS", label: "AllocCPUS" },
    { key: "AllocNodes", label: "AllocNodes" },
];

function getSortedJobs() {
    return [...jobsCache].sort((a, b) => {
        const av = a[tableSortCol] ?? -Infinity;
        const bv = b[tableSortCol] ?? -Infinity;
        if (av < bv) return tableSortAsc ? -1 : 1;
        if (av > bv) return tableSortAsc ? 1 : -1;
        return 0;
    });
}

function effCellClass(key, val) {
    if (!["CPU_Efficiency", "Memory_Efficiency"].includes(key) || val == null) return "";
    if (val >= 70) return "eff-good";
    if (val >= 40) return "eff-warn";
    return "eff-danger";
}

// Vykreslenie tabuľky úloh s pagináciou
function renderTable() {
    const sorted = getSortedJobs();
    const total = sorted.length;
    const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
    tablePage = Math.min(tablePage, pages - 1);
    const slice = sorted.slice(tablePage * PAGE_SIZE, (tablePage + 1) * PAGE_SIZE);

    document.getElementById("jobs-thead").innerHTML =
        "<tr>" + TABLE_COLS.map(c => {
            const isSorted = c.key === tableSortCol;
            const icon = isSorted ? (tableSortAsc ? "▲" : "▼") : "▲";
            return `<th class="${isSorted ? "sorted" : ""}" data-col="${c.key}">
                ${c.label}<span class="sort-icon">${icon}</span>
            </th>`;
        }).join("") + "</tr>";

    document.getElementById("jobs-tbody").innerHTML = slice.map(job =>
        `<tr data-jobid="${job.JobID}">` +
        TABLE_COLS.map(c => {
            const v = job[c.key];
            const disp = v == null ? "—" : (typeof v === "number" ? fmtVal(v) : v);
            return `<td class="${effCellClass(c.key, v)}" title="${v ?? ""}">${disp}</td>`;
        }).join("") +
        "</tr>"
    ).join("");

    document.getElementById("table-info").textContent =
        `Zobrazených ${slice.length} z ${total.toLocaleString("sk-SK")} úloh`;
    document.getElementById("page-info").textContent = `${tablePage + 1} / ${pages}`;
    document.getElementById("page-prev").disabled = tablePage === 0;
    document.getElementById("page-next").disabled = tablePage >= pages - 1;

    document.querySelectorAll("#jobs-tbody tr").forEach(row => {
        row.addEventListener("click", () => {
            const job = jobsCache.find(j => j.JobID === row.dataset.jobid);
            if (job) showDetail(job);
        });
    });

    document.querySelectorAll("#jobs-thead th").forEach(th => {
        th.addEventListener("click", () => {
            if (tableSortCol === th.dataset.col) {
                tableSortAsc = !tableSortAsc;
            } else {
                tableSortCol = th.dataset.col;
                tableSortAsc = true;
            }
            renderTable();
        });
    });
}

document.getElementById("page-prev").addEventListener("click", () => { tablePage--; renderTable(); });
document.getElementById("page-next").addEventListener("click", () => { tablePage++; renderTable(); });

function setLoading(on, msg = "") {
    loadingEl.textContent = msg;
    loadingEl.classList.toggle("show", on);
}