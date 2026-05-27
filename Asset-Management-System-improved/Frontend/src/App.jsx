import { useState, useEffect, useCallback } from "react";
import axios from "axios";

const API = "http://127.0.0.1:8000/api";

const TIME_OPTIONS = [];
for (let h = 0; h < 24; h++) {
  for (let m = 0; m < 60; m += 30) {
    const hh = String(h).padStart(2, "0");
    const mm = String(m).padStart(2, "0");
    const val = `${hh}:${mm}`;
    const hour12 = h === 0 ? 12 : h > 12 ? h - 12 : h;
    const label = `${String(hour12).padStart(2, "0")}:${mm} ${h < 12 ? "AM" : "PM"}`;
    TIME_OPTIONS.push({ value: val, label });
  }
}

function formatTime12(t) {
  if (!t) return "";
  const [h, m] = t.split(":").map(Number);
  const hr12 = h === 0 ? 12 : h > 12 ? h - 12 : h;
  return `${String(hr12).padStart(2, "0")}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
}
function formatDate(d) {
  if (!d) return "";
  return new Date(d + "T00:00:00").toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", year: "numeric" });
}
function isPastEndTime(ed, et) {
  const now = new Date();
  const [h, m] = et.split(":").map(Number);
  const end = new Date(ed + "T00:00:00"); end.setHours(h, m, 0, 0);
  return now > end;
}

function BarChart({ data, valueKey, labelKey, color, dark }) {
  if (!data || data.length === 0) return null;
  const max = Math.max(...data.map(d => d[valueKey]));
  const W = 100, H = 60, barW = Math.min(20, (W / data.length) - 4);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} style={{ width: "100%", height: 80 }}>
      {data.map((d, i) => {
        const barH = max > 0 ? (d[valueKey] / max) * (H - 16) : 0;
        const x = (i / data.length) * W + (W / data.length - barW) / 2;
        const y = H - 12 - barH;
        return (
          <g key={i}>
            <rect x={x} y={y} width={barW} height={barH} rx={3} fill={color} opacity={0.85} />
            <text x={x + barW / 2} y={H - 2} textAnchor="middle" fontSize={5} fill={dark ? "#6b7280" : "#9ca3af"}>
              {String(d[labelKey]).split(" ")[0].slice(0, 6)}
            </text>
            <text x={x + barW / 2} y={y - 2} textAnchor="middle" fontSize={5} fill={color} fontWeight="bold">{d[valueKey]}</text>
          </g>
        );
      })}
    </svg>
  );
}

function DonutChart({ segments, size = 80 }) {
  const total = segments.reduce((s, x) => s + x.value, 0);
  if (total === 0) return null;
  let cumulative = 0;
  const r = 30, cx = size / 2, cy = size / 2;
  const slices = segments.map(seg => {
    const pct = seg.value / total;
    const start = cumulative; cumulative += pct;
    const sa = start * 2 * Math.PI - Math.PI / 2;
    const ea = cumulative * 2 * Math.PI - Math.PI / 2;
    const x1 = cx + r * Math.cos(sa), y1 = cy + r * Math.sin(sa);
    const x2 = cx + r * Math.cos(ea), y2 = cy + r * Math.sin(ea);
    return { ...seg, d: `M ${cx} ${cy} L ${x1} ${y1} A ${r} ${r} 0 ${pct > 0.5 ? 1 : 0} 1 ${x2} ${y2} Z` };
  });
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
      {slices.map((s, i) => <path key={i} d={s.d} fill={s.color} opacity={0.9} />)}
      <circle cx={cx} cy={cy} r={r * 0.55} fill="var(--card-bg)" />
      <text x={cx} y={cy + 4} textAnchor="middle" fontSize={10} fontWeight="bold" fill="var(--text-primary)">{total}</text>
    </svg>
  );
}

function StatusBadge({ status }) {
  const map = {
    available:   { bg: "var(--green-bg)",  color: "var(--green)",  label: "Available" },
    in_use:      { bg: "var(--red-bg)",    color: "var(--red)",    label: "In Use" },
    maintenance: { bg: "var(--amber-bg)",  color: "var(--amber)",  label: "Maintenance" },
    with_us:     { bg: "var(--blue-bg)",   color: "var(--blue)",   label: "With Us" },
    active:      { bg: "var(--red-bg)",    color: "var(--red)",    label: "Active" },
    completed:   { bg: "var(--green-bg)",  color: "var(--green)",  label: "Returned" },
  };
  const s = map[status] || map.available;
  return <span style={{ background: s.bg, color: s.color, padding: "3px 10px", borderRadius: 20, fontSize: 11, fontWeight: 700, letterSpacing: "0.02em", whiteSpace: "nowrap" }}>{s.label}</span>;
}

export default function App() {
  const today = new Date().toISOString().split("T")[0];
  const [dark, setDark] = useState(() => window.matchMedia("(prefers-color-scheme: dark)").matches);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [page, setPage]               = useState("availability");
  const [dashboard, setDashboard]     = useState(null);
  const [message, setMessage]         = useState("");
  const [msgType, setMsgType]         = useState("success");

  // ── Availability
  const [availData, setAvailData]     = useState(null);
  const [availLoaded, setAvailLoaded] = useState(false);

  // ── Laptops
  const [laptops, setLaptops]         = useState([]);
  const [laptopSearch, setLaptopSearch] = useState("");
  const [editId, setEditId]           = useState(null);
  const [editName, setEditName]       = useState(""); const [editSerial, setEditSerial] = useState("");
  const [editModel, setEditModel]     = useState(""); const [editRam, setEditRam]       = useState("");
  const [editLoc, setEditLoc]         = useState("");
  const [newName, setNewName]         = useState(""); const [newSerial, setNewSerial]   = useState("");
  const [newModel, setNewModel]       = useState(""); const [newRam, setNewRam]         = useState("");
  const [newLoc, setNewLoc]           = useState("");

  // ── Users
  const [users, setUsers]             = useState([]);
  const [showAddUser, setShowAddUser] = useState(false);
  const [newUserName, setNewUserName] = useState(""); const [newUserEmail, setNewUserEmail] = useState("");
  const [newUserDept, setNewUserDept] = useState(""); const [newUserId, setNewUserId]       = useState("");
  const [newUserPhone, setNewUserPhone] = useState("");
  const [editUserId, setEditUserId]   = useState(null);
  const [editUserName, setEditUserName] = useState(""); const [editUserEmail, setEditUserEmail] = useState("");
  const [editUserDept, setEditUserDept] = useState(""); const [editUserUid, setEditUserUid]     = useState("");
  const [editUserPhone, setEditUserPhone] = useState("");
  // ── Assign from user page
  const [assigningUser, setAssigningUser] = useState(null);
  const [assignLaptopId, setAssignLaptopId] = useState("");
  const [assignStartDate, setAssignStartDate] = useState(today);
  const [assignStartTime, setAssignStartTime] = useState("09:00");
  const [assignEndDate, setAssignEndDate]     = useState(today);
  const [assignEndTime, setAssignEndTime]     = useState("17:00");
  const [availableLaptops, setAvailableLaptops] = useState([]);

  // ── Reports
  const [reports, setReports]         = useState(null);
  const [reportTab, setReportTab]     = useState("history");
  const [selectedLaptopId, setSelectedLaptopId] = useState("");
  const [laptopHistory, setLaptopHistory]       = useState(null);
  const [historyLoading, setHistoryLoading]     = useState(false);

  const themeVars = dark ? `
    :root {
      --bg:#0f1117;--sidebar-bg:#161b27;--card-bg:#1a2035;--border:#2a3045;
      --text-primary:#e8edf5;--text-secondary:#8892a4;--text-muted:#5a6478;
      --accent:#6366f1;--accent-light:#818cf8;--accent-bg:rgba(99,102,241,0.15);
      --green:#4ade80;--green-bg:rgba(74,222,128,0.15);
      --red:#f87171;--red-bg:rgba(248,113,113,0.15);
      --amber:#fbbf24;--amber-bg:rgba(251,191,36,0.15);
      --blue:#60a5fa;--blue-bg:rgba(96,165,250,0.15);
      --hover-bg:rgba(255,255,255,0.04);--input-bg:#1e2537;
      --shadow:0 4px 24px rgba(0,0,0,0.4);
    }` : `
    :root {
      --bg:#f0f3f9;--sidebar-bg:#ffffff;--card-bg:#ffffff;--border:#e4e9f2;
      --text-primary:#111827;--text-secondary:#6b7280;--text-muted:#9ca3af;
      --accent:#6366f1;--accent-light:#818cf8;--accent-bg:#eef2ff;
      --green:#16a34a;--green-bg:#dcfce7;
      --red:#dc2626;--red-bg:#fee2e2;
      --amber:#d97706;--amber-bg:#fef3c7;
      --blue:#2563eb;--blue-bg:#dbeafe;
      --hover-bg:#f9fafb;--input-bg:#ffffff;
      --shadow:0 2px 12px rgba(0,0,0,0.08);
    }`;

  function showMsg(t, type = "success") { setMessage(t); setMsgType(type); setTimeout(() => setMessage(""), 4000); }

  useEffect(() => {
    axios.get(`${API}/dashboard/`).then(r => setDashboard(r.data));
    const iv = setInterval(() => axios.get(`${API}/dashboard/`).then(r => setDashboard(r.data)), 30000);
    return () => clearInterval(iv);
  }, []);

  function loadAvailability() {
    axios.get(`${API}/availability/`).then(r => { setAvailData(r.data); setAvailLoaded(true); });
    setPage("availability"); setSidebarOpen(false);
  }
  function loadLaptops() {
    axios.get(`${API}/laptops/`).then(r => setLaptops(r.data.laptops));
    setPage("laptops"); setLaptopSearch(""); setSidebarOpen(false);
  }
  function loadUsers() {
    axios.get(`${API}/users/`).then(r => setUsers(r.data.users));
    setPage("users"); setSidebarOpen(false);
  }
  function loadReports() {
    axios.get(`${API}/reports/`).then(r => setReports(r.data));
    setPage("reports"); setSidebarOpen(false);
  }
  function releaseLaptops() {
    axios.post(`${API}/release/`).then(r => {
      showMsg(`Released ${r.data.released} overdue laptops`);
      axios.get(`${API}/dashboard/`).then(d => setDashboard(d.data));
      if (availLoaded) loadAvailability();
    });
  }

  // ── Laptop CRUD
  function addLaptop() {
    if (!newName || !newModel || !newRam) { showMsg("Name, model and RAM required", "error"); return; }
    axios.post(`${API}/laptops/add/`, { name: newName, serial_number: newSerial, model: newModel, ram_gb: parseInt(newRam), location: newLoc })
      .then(r => { if (r.data.success) { showMsg(r.data.message); setNewName(""); setNewSerial(""); setNewModel(""); setNewRam(""); setNewLoc(""); loadLaptops(); axios.get(`${API}/dashboard/`).then(d => setDashboard(d.data)); } else showMsg(r.data.reason, "error"); });
  }
  function startEdit(l) { setEditId(l.id); setEditName(l.name); setEditSerial(l.serial_number||""); setEditModel(l.model); setEditRam(l.ram_gb); setEditLoc(l.location||""); }
  function saveEdit() {
    axios.put(`${API}/laptops/${editId}/edit/`, { name: editName, serial_number: editSerial, model: editModel, ram_gb: parseInt(editRam), location: editLoc })
      .then(r => { if (r.data.success) { showMsg(r.data.message); setEditId(null); loadLaptops(); } else showMsg(r.data.reason, "error"); });
  }
  function updateLaptopStatus(id, status) {
    axios.patch(`${API}/laptops/${id}/status/`, { status })
      .then(r => { if (r.data.success) { showMsg(r.data.message); loadLaptops(); axios.get(`${API}/dashboard/`).then(d => setDashboard(d.data)); } else showMsg(r.data.reason, "error"); });
  }
  function deleteLaptop(id, name) {
    if (!window.confirm(`Delete ${name}?`)) return;
    axios.delete(`${API}/laptops/${id}/delete/`).then(r => { if (r.data.success) { showMsg(r.data.message); loadLaptops(); axios.get(`${API}/dashboard/`).then(d => setDashboard(d.data)); } else showMsg(r.data.reason, "error"); });
  }
  function returnLaptop(assignmentId, laptopName) {
    if (!window.confirm(`Return ${laptopName}?`)) return;
    axios.post(`${API}/assignments/${assignmentId}/return/`).then(r => {
      if (r.data.success) { showMsg(`${laptopName} returned`); loadLaptops(); axios.get(`${API}/dashboard/`).then(d => setDashboard(d.data)); }
      else showMsg(r.data.reason, "error");
    });
  }

  // ── User CRUD
  function addUser() {
    if (!newUserName || !newUserEmail || !newUserDept) { showMsg("Name, email and department required", "error"); return; }
    axios.post(`${API}/users/add/`, { name: newUserName, email: newUserEmail, department: newUserDept, user_id: newUserId, phone: newUserPhone })
      .then(r => { if (r.data.success) { showMsg(r.data.message); setNewUserName(""); setNewUserEmail(""); setNewUserDept(""); setNewUserId(""); setNewUserPhone(""); setShowAddUser(false); loadUsers(); } else showMsg(r.data.reason, "error"); });
  }
  function startEditUser(u) { setEditUserId(u.id); setEditUserName(u.name); setEditUserEmail(u.email); setEditUserDept(u.department); setEditUserUid(u.user_id||""); setEditUserPhone(u.phone||""); }
  function saveEditUser() {
    axios.put(`${API}/users/${editUserId}/edit/`, { name: editUserName, email: editUserEmail, department: editUserDept, user_id: editUserUid, phone: editUserPhone })
      .then(r => { if (r.data.success) { showMsg(r.data.message); setEditUserId(null); loadUsers(); } else showMsg(r.data.reason, "error"); });
  }
  function deleteUser(id, name) {
    if (!window.confirm(`Delete ${name}?`)) return;
    axios.delete(`${API}/users/${id}/delete/`).then(r => { if (r.data.success) { showMsg(r.data.message); loadUsers(); } else showMsg(r.data.reason, "error"); });
  }

  // ── Assign from user page
  function openAssignForUser(u) {
    setAssigningUser(u);
    setAssignLaptopId(""); setAssignStartDate(today); setAssignStartTime("09:00");
    setAssignEndDate(today); setAssignEndTime("17:00");
    axios.get(`${API}/availability/`).then(r => setAvailableLaptops(r.data.available || []));
  }
  function confirmAssignToUser() {
    if (!assignLaptopId) { showMsg("Select a laptop", "error"); return; }
    axios.post(`${API}/assign/`, { laptop_id: parseInt(assignLaptopId), user_id: assigningUser.id, start_date: assignStartDate, start_time: assignStartTime, end_date: assignEndDate, end_time: assignEndTime })
      .then(r => {
        if (r.data.success) { showMsg(r.data.message); setAssigningUser(null); loadUsers(); axios.get(`${API}/dashboard/`).then(d => setDashboard(d.data)); }
        else showMsg(r.data.reason, "error");
      });
  }
  function returnFromUser(assignmentId, laptopName, userName) {
    if (!window.confirm(`Return ${laptopName} from ${userName}?`)) return;
    axios.post(`${API}/assignments/${assignmentId}/return/`).then(r => {
      if (r.data.success) { showMsg(`${laptopName} returned`); loadUsers(); axios.get(`${API}/dashboard/`).then(d => setDashboard(d.data)); }
      else showMsg(r.data.reason, "error");
    });
  }

  // ── Laptop history for reports
  function loadLaptopHistory(lid) {
    if (!lid) { setLaptopHistory(null); return; }
    setHistoryLoading(true);
    axios.get(`${API}/laptops/${lid}/history/`).then(r => { setLaptopHistory(r.data); setHistoryLoading(false); });
  }

  const filteredLaptops = laptops.filter(l =>
    [l.name, l.model, l.serial_number||"", l.location||""].some(f => f.toLowerCase().includes(laptopSearch.toLowerCase()))
  );

  const navItems = [
    { id: "availability", label: "Availability", icon: "◎", action: loadAvailability },
    { id: "laptops",      label: "Laptops",      icon: "💻", action: loadLaptops },
    { id: "users",        label: "Users",         icon: "👤", action: loadUsers },
    { id: "reports",      label: "Reports",       icon: "📊", action: loadReports },
  ];

  const S = {
    card:      { background: "var(--card-bg)", borderRadius: 14, padding: 20, boxShadow: "var(--shadow)", border: "1px solid var(--border)", marginBottom: 16 },
    input:     { padding: "9px 12px", borderRadius: 8, border: "1px solid var(--border)", fontSize: 14, width: "100%", background: "var(--input-bg)", color: "var(--text-primary)", fontFamily: "inherit" },
    label:     { display: "block", marginBottom: 5, fontSize: 12, fontWeight: 600, color: "var(--text-secondary)", textTransform: "uppercase", letterSpacing: "0.05em" },
    td:        { padding: "11px 14px", fontSize: 13, color: "var(--text-secondary)", verticalAlign: "middle" },
    editInput: { padding: "5px 8px", borderRadius: 6, border: "1px solid var(--accent)", fontSize: 13, width: "100%", background: "var(--input-bg)", color: "var(--text-primary)" },
    primaryBtn:{ background: "linear-gradient(135deg,var(--accent),var(--accent-light))", color: "#fff", border: "none", padding: "9px 18px", borderRadius: 8, cursor: "pointer", fontSize: 14, fontWeight: 600, whiteSpace: "nowrap" },
    smBtn:     (c) => ({ background: c, color: "#fff", border: "none", padding: "4px 10px", borderRadius: 6, cursor: "pointer", fontSize: 12, fontWeight: 500 }),
    th:        { padding: "10px 14px", textAlign: "left", fontSize: 11, fontWeight: 700, color: "var(--text-muted)", textTransform: "uppercase", letterSpacing: "0.05em" },
  };

  return (
    <>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap');
        ${themeVars}
        *,*::before,*::after{box-sizing:border-box;}
        body{margin:0;background:var(--bg);color:var(--text-primary);font-family:'Plus Jakarta Sans','Segoe UI',sans-serif;}
        input,select,button{font-family:inherit;}
        input:focus,select:focus{outline:none;border-color:var(--accent)!important;box-shadow:0 0 0 3px rgba(99,102,241,0.15);}
        ::-webkit-scrollbar{width:5px;height:5px;}
        ::-webkit-scrollbar-thumb{background:var(--border);border-radius:3px;}
        .nav-btn{transition:all 0.15s;}.nav-btn:hover{background:var(--hover-bg)!important;}
        .row-hover:hover{background:var(--hover-bg)!important;}
        .card-hover{transition:transform 0.15s,box-shadow 0.15s;}
        .card-hover:hover{transform:translateY(-2px);box-shadow:0 8px 32px rgba(0,0,0,0.15)!important;}
        @keyframes slideIn{from{opacity:0;transform:translateY(-8px);}to{opacity:1;transform:translateY(0);}}
        @keyframes fadeIn{from{opacity:0;}to{opacity:1;}}
        .toast{animation:slideIn 0.3s ease;}.modal-backdrop{animation:fadeIn 0.2s ease;}
        @media(max-width:768px){
          .sidebar{transform:translateX(-100%);transition:transform 0.3s ease;}
          .sidebar.open{transform:translateX(0);}
          .main-content{margin-left:0!important;}
          .rg{grid-template-columns:1fr!important;}
          .table-scroll{overflow-x:auto;}
        }
        @media(min-width:769px){.mob-bar{display:none!important;}.sidebar{transform:none!important;}}
      `}</style>

      <div style={{ minHeight: "100vh", background: "var(--bg)", display: "flex" }}>

        {sidebarOpen && <div onClick={() => setSidebarOpen(false)} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.5)", zIndex: 40 }} className="modal-backdrop" />}

        {/* ── SIDEBAR ── */}
        <aside className={`sidebar${sidebarOpen ? " open" : ""}`}
          style={{ width: 230, background: "var(--sidebar-bg)", borderRight: "1px solid var(--border)", minHeight: "100vh", position: "fixed", left: 0, top: 0, display: "flex", flexDirection: "column", zIndex: 50 }}>
          <div style={{ padding: "20px 18px 16px", borderBottom: "1px solid var(--border)" }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <div style={{ width: 36, height: 36, background: "linear-gradient(135deg,#6366f1,#818cf8)", borderRadius: 10, display: "flex", alignItems: "center", justifyContent: "center", color: "#fff", fontSize: 18 }}>💼</div>
                <div>
                  <div style={{ fontWeight: 800, fontSize: 15, color: "var(--text-primary)" }}>AssetTrack</div>
                  <div style={{ fontSize: 11, color: "var(--text-muted)", fontWeight: 500 }}>Laptop Manager</div>
                </div>
              </div>
              <button onClick={() => setDark(!dark)} style={{ background: "var(--accent-bg)", border: "none", borderRadius: 8, padding: "6px 8px", cursor: "pointer", fontSize: 14, color: "var(--accent)" }}>{dark ? "☀️" : "🌙"}</button>
            </div>
          </div>

          {dashboard && (
            <div style={{ padding: "14px 16px", borderBottom: "1px solid var(--border)" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <DonutChart size={72} segments={[
                  { value: dashboard.available,   color: "#4ade80" },
                  { value: dashboard.in_use,       color: "#f87171" },
                  { value: dashboard.maintenance,  color: "#fbbf24" },
                  { value: dashboard.with_us || 0, color: "#60a5fa" },
                ]} />
                <div style={{ display: "grid", gap: 3, flex: 1, marginLeft: 10 }}>
                  {[
                    { label: "Total",       value: dashboard.total,         color: "var(--accent)" },
                    { label: "Available",   value: dashboard.available,     color: "var(--green)" },
                    { label: "In Use",      value: dashboard.in_use,        color: "var(--red)" },
                    { label: "Maintenance", value: dashboard.maintenance,   color: "var(--amber)" },
                    { label: "With Us",     value: dashboard.with_us || 0,  color: "var(--blue)" },
                  ].map(s => (
                    <div key={s.label} style={{ display: "flex", justifyContent: "space-between" }}>
                      <span style={{ fontSize: 11, color: "var(--text-muted)", fontWeight: 500 }}>{s.label}</span>
                      <span style={{ fontSize: 12, fontWeight: 700, color: s.color }}>{s.value}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          <nav style={{ padding: "10px", flex: 1 }}>
            {navItems.map(item => (
              <button key={item.id} onClick={item.action} className="nav-btn"
                style={{ width: "100%", display: "flex", alignItems: "center", gap: 10, padding: "9px 12px", borderRadius: 9, border: "none", cursor: "pointer", marginBottom: 2, textAlign: "left", background: page === item.id ? "var(--accent-bg)" : "transparent", color: page === item.id ? "var(--accent)" : "var(--text-secondary)", fontSize: 14, fontWeight: page === item.id ? 700 : 500 }}>
                <span>{item.icon}</span>{item.label}
                {page === item.id && <span style={{ marginLeft: "auto", width: 6, height: 6, borderRadius: "50%", background: "var(--accent)" }} />}
              </button>
            ))}
          </nav>

          <div style={{ padding: "12px 10px", borderTop: "1px solid var(--border)" }}>
            <button onClick={releaseLaptops} className="nav-btn"
              style={{ width: "100%", background: "transparent", color: "var(--text-muted)", border: "1px solid var(--border)", padding: "8px", borderRadius: 8, cursor: "pointer", fontSize: 12, fontWeight: 500 }}>
              ↺ Release Overdue
            </button>
          </div>
        </aside>

        {/* ── MAIN ── */}
        <main className="main-content" style={{ marginLeft: 230, flex: 1, padding: "24px 28px", minWidth: 0 }}>

          <div className="mob-bar" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 20 }}>
            <button onClick={() => setSidebarOpen(!sidebarOpen)} style={{ background: "var(--card-bg)", border: "1px solid var(--border)", borderRadius: 9, padding: "8px 12px", cursor: "pointer", fontSize: 18 }}>☰</button>
            <div style={{ fontWeight: 800, fontSize: 16, color: "var(--text-primary)" }}>AssetTrack</div>
            <button onClick={() => setDark(!dark)} style={{ background: "var(--card-bg)", border: "1px solid var(--border)", borderRadius: 9, padding: "8px 12px", cursor: "pointer", fontSize: 14 }}>{dark ? "☀️" : "🌙"}</button>
          </div>

          {message && (
            <div className="toast" style={{ position: "fixed", top: 20, right: 20, zIndex: 999, background: msgType === "error" ? "#ef4444" : "#22c55e", color: "#fff", padding: "12px 18px", borderRadius: 12, boxShadow: "0 8px 32px rgba(0,0,0,0.2)", display: "flex", alignItems: "center", gap: 8, fontSize: 14, fontWeight: 600, maxWidth: 360 }}>
              {msgType === "error" ? "⚠" : "✓"} {message}
              <button onClick={() => setMessage("")} style={{ background: "none", border: "none", color: "#fff", cursor: "pointer", fontSize: 20, lineHeight: 1, marginLeft: 6 }}>×</button>
            </div>
          )}

          {/* ── ASSIGN TO USER MODAL ── */}
          {assigningUser && (
            <div className="modal-backdrop" style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.55)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 200, padding: 16 }}>
              <div style={{ background: "var(--card-bg)", borderRadius: 20, padding: 28, width: "100%", maxWidth: 500, boxShadow: "0 24px 80px rgba(0,0,0,0.3)", border: "1px solid var(--border)" }}>
                <div style={{ fontWeight: 800, fontSize: 18, color: "var(--text-primary)", marginBottom: 4 }}>Assign Laptop</div>
                <div style={{ color: "var(--text-muted)", fontSize: 13, marginBottom: 18 }}>To <strong style={{ color: "var(--accent)" }}>{assigningUser.name}</strong> ({assigningUser.department})</div>

                <div style={{ display: "grid", gap: 14 }}>
                  <div>
                    <label style={S.label}>Select Laptop</label>
                    <select style={S.input} value={assignLaptopId} onChange={e => setAssignLaptopId(e.target.value)}>
                      <option value="">-- Choose available laptop --</option>
                      {availableLaptops.map(l => <option key={l.id} value={l.id}>{l.name} — {l.model} ({l.ram_gb}GB)</option>)}
                    </select>
                  </div>
                  <div className="rg" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
                    <div>
                      <label style={S.label}>Start Date</label>
                      <input type="date" style={S.input} value={assignStartDate} min={today} onChange={e => setAssignStartDate(e.target.value)} />
                    </div>
                    <div>
                      <label style={S.label}>Start Time</label>
                      <select style={S.input} value={assignStartTime} onChange={e => setAssignStartTime(e.target.value)}>
                        {TIME_OPTIONS.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}
                      </select>
                    </div>
                    <div>
                      <label style={S.label}>End Date</label>
                      <input type="date" style={S.input} value={assignEndDate} min={assignStartDate} onChange={e => setAssignEndDate(e.target.value)} />
                    </div>
                    <div>
                      <label style={S.label}>End Time</label>
                      <select style={S.input} value={assignEndTime} onChange={e => setAssignEndTime(e.target.value)}>
                        {TIME_OPTIONS.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}
                      </select>
                    </div>
                  </div>
                </div>

                <div style={{ display: "flex", gap: 10, marginTop: 20 }}>
                  <button onClick={confirmAssignToUser} style={{ ...S.primaryBtn, flex: 1, padding: 11 }}>Confirm Assign</button>
                  <button onClick={() => setAssigningUser(null)} style={{ flex: 1, background: "var(--hover-bg)", color: "var(--text-secondary)", border: "1px solid var(--border)", padding: 11, borderRadius: 8, cursor: "pointer", fontWeight: 600, fontSize: 14 }}>Cancel</button>
                </div>
              </div>
            </div>
          )}

          {/* ══════════ AVAILABILITY PAGE ══════════ */}
          {page === "availability" && (
            <div>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 22, flexWrap: "wrap", gap: 12 }}>
                <div>
                  <h1 style={{ fontSize: 26, fontWeight: 800, color: "var(--text-primary)", margin: 0, letterSpacing: "-0.03em" }}>Availability</h1>
                  <p style={{ color: "var(--text-muted)", margin: "4px 0 0", fontSize: 14 }}>Current laptop status at a glance</p>
                </div>
                <button onClick={loadAvailability} style={S.primaryBtn}>↺ Refresh</button>
              </div>

              {!availLoaded ? (
                <div style={{ ...S.card, textAlign: "center", padding: 48, color: "var(--text-muted)" }}>
                  <div style={{ fontSize: 48, marginBottom: 12 }}>📋</div>
                  <div style={{ fontWeight: 700, color: "var(--text-secondary)", fontSize: 16, marginBottom: 8 }}>Click Refresh to load availability</div>
                </div>
              ) : availData && (
                <>
                  {/* Summary cards */}
                  <div className="rg" style={{ display: "grid", gridTemplateColumns: "repeat(4,1fr)", gap: 14, marginBottom: 24 }}>
                    {[
                      { label: "Available",   value: availData.counts.available,   color: "var(--green)",  bg: "var(--green-bg)",  icon: "✅" },
                      { label: "In Use",      value: availData.counts.in_use,      color: "var(--red)",    bg: "var(--red-bg)",    icon: "🔴" },
                      { label: "Maintenance", value: availData.counts.maintenance, color: "var(--amber)",  bg: "var(--amber-bg)",  icon: "🔧" },
                      { label: "With Us",     value: availData.counts.with_us,     color: "var(--blue)",   bg: "var(--blue-bg)",   icon: "🏠" },
                    ].map(c => (
                      <div key={c.label} className="card-hover" style={{ background: "var(--card-bg)", borderRadius: 14, padding: "18px 20px", border: `1.5px solid ${c.bg}`, boxShadow: "var(--shadow)", display: "flex", alignItems: "center", gap: 14 }}>
                        <div style={{ fontSize: 28 }}>{c.icon}</div>
                        <div>
                          <div style={{ fontSize: 12, color: "var(--text-muted)", fontWeight: 600, marginBottom: 2 }}>{c.label}</div>
                          <div style={{ fontSize: 32, fontWeight: 800, color: c.color, lineHeight: 1 }}>{c.value}</div>
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* Laptop lists */}
                  <div className="rg" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 20 }}>
                    {/* Available */}
                    <div>
                      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 12 }}>
                        <div style={{ width: 10, height: 10, borderRadius: "50%", background: "var(--green)" }} />
                        <span style={{ fontWeight: 700, color: "var(--text-primary)", fontSize: 15 }}>Available</span>
                        <span style={{ background: "var(--green-bg)", color: "var(--green)", padding: "2px 10px", borderRadius: 20, fontSize: 12, fontWeight: 700 }}>{availData.counts.available}</span>
                      </div>
                      {availData.available.length === 0
                        ? <div style={{ ...S.card, textAlign: "center", padding: 24, color: "var(--text-muted)", fontSize: 14 }}>No available laptops</div>
                        : <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                          {availData.available.map(l => (
                            <div key={l.id} style={{ background: "var(--card-bg)", borderRadius: 10, padding: "12px 14px", border: "1px solid var(--green-bg)", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                              <div>
                                <div style={{ fontWeight: 700, color: "var(--text-primary)", fontSize: 14 }}>{l.name}</div>
                                <div style={{ fontSize: 12, color: "var(--text-muted)" }}>{l.model} · {l.ram_gb}GB{l.location !== "—" ? ` · 📍${l.location}` : ""}</div>
                              </div>
                              <StatusBadge status="available" />
                            </div>
                          ))}
                        </div>}
                    </div>

                    {/* In Use */}
                    <div>
                      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 12 }}>
                        <div style={{ width: 10, height: 10, borderRadius: "50%", background: "var(--red)" }} />
                        <span style={{ fontWeight: 700, color: "var(--text-primary)", fontSize: 15 }}>In Use</span>
                        <span style={{ background: "var(--red-bg)", color: "var(--red)", padding: "2px 10px", borderRadius: 20, fontSize: 12, fontWeight: 700 }}>{availData.counts.in_use}</span>
                      </div>
                      {availData.in_use.length === 0
                        ? <div style={{ ...S.card, textAlign: "center", padding: 24, color: "var(--text-muted)", fontSize: 14 }}>No laptops in use</div>
                        : <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                          {availData.in_use.map(l => (
                            <div key={l.id} style={{ background: "var(--card-bg)", borderRadius: 10, padding: "12px 14px", border: "1px solid var(--red-bg)" }}>
                              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
                                <div>
                                  <div style={{ fontWeight: 700, color: "var(--text-primary)", fontSize: 14 }}>{l.name}</div>
                                  <div style={{ fontSize: 12, color: "var(--text-muted)" }}>{l.model} · {l.ram_gb}GB</div>
                                </div>
                                <StatusBadge status="in_use" />
                              </div>
                              {l.assigned_to && <div style={{ fontSize: 12, color: "var(--text-secondary)", marginTop: 6 }}>👤 <strong>{l.assigned_to}</strong></div>}
                              {l.due_back && <div style={{ fontSize: 11, color: "var(--text-muted)", marginTop: 2 }}>Due: {l.due_back}</div>}
                            </div>
                          ))}
                        </div>}
                    </div>

                    {/* Maintenance */}
                    {availData.maintenance.length > 0 && (
                      <div>
                        <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 12 }}>
                          <div style={{ width: 10, height: 10, borderRadius: "50%", background: "var(--amber)" }} />
                          <span style={{ fontWeight: 700, color: "var(--text-primary)", fontSize: 15 }}>Maintenance</span>
                          <span style={{ background: "var(--amber-bg)", color: "var(--amber)", padding: "2px 10px", borderRadius: 20, fontSize: 12, fontWeight: 700 }}>{availData.counts.maintenance}</span>
                        </div>
                        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                          {availData.maintenance.map(l => (
                            <div key={l.id} style={{ background: "var(--card-bg)", borderRadius: 10, padding: "12px 14px", border: "1px solid var(--amber-bg)", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                              <div>
                                <div style={{ fontWeight: 700, color: "var(--text-primary)", fontSize: 14 }}>{l.name}</div>
                                <div style={{ fontSize: 12, color: "var(--text-muted)" }}>{l.model} · {l.ram_gb}GB</div>
                              </div>
                              <StatusBadge status="maintenance" />
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* With Us */}
                    {availData.with_us.length > 0 && (
                      <div>
                        <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 12 }}>
                          <div style={{ width: 10, height: 10, borderRadius: "50%", background: "var(--blue)" }} />
                          <span style={{ fontWeight: 700, color: "var(--text-primary)", fontSize: 15 }}>With Us</span>
                          <span style={{ background: "var(--blue-bg)", color: "var(--blue)", padding: "2px 10px", borderRadius: 20, fontSize: 12, fontWeight: 700 }}>{availData.counts.with_us}</span>
                        </div>
                        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                          {availData.with_us.map(l => (
                            <div key={l.id} style={{ background: "var(--card-bg)", borderRadius: 10, padding: "12px 14px", border: "1px solid var(--blue-bg)", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                              <div>
                                <div style={{ fontWeight: 700, color: "var(--text-primary)", fontSize: 14 }}>{l.name}</div>
                                <div style={{ fontSize: 12, color: "var(--text-muted)" }}>{l.model} · {l.ram_gb}GB</div>
                              </div>
                              <StatusBadge status="with_us" />
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                </>
              )}
            </div>
          )}

          {/* ══════════ LAPTOPS PAGE ══════════ */}
          {page === "laptops" && (
            <div>
              <div style={{ marginBottom: 20 }}>
                <h1 style={{ fontSize: 26, fontWeight: 800, color: "var(--text-primary)", margin: 0, letterSpacing: "-0.03em" }}>Laptops</h1>
                <p style={{ color: "var(--text-muted)", margin: "4px 0 0", fontSize: 14 }}>{filteredLaptops.length} devices</p>
              </div>

              <div style={S.card}>
                <div style={{ fontWeight: 700, color: "var(--text-primary)", marginBottom: 14, fontSize: 14 }}>Add New Laptop</div>
                <div className="rg" style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr 1fr 1fr auto", gap: 10 }}>
                  <input style={S.input} placeholder="Name" value={newName} onChange={e => setNewName(e.target.value)} />
                  <input style={S.input} placeholder="Serial No." value={newSerial} onChange={e => setNewSerial(e.target.value)} />
                  <input style={S.input} placeholder="Model" value={newModel} onChange={e => setNewModel(e.target.value)} />
                  <select style={S.input} value={newRam} onChange={e => setNewRam(e.target.value)}>
                    <option value="">RAM</option>
                    {["4","8","16","32","64"].map(r => <option key={r} value={r}>{r} GB</option>)}
                  </select>
                  <input style={S.input} placeholder="Location" value={newLoc} onChange={e => setNewLoc(e.target.value)} />
                  <button onClick={addLaptop} style={S.primaryBtn}>Add</button>
                </div>
              </div>

              <input style={{ ...S.input, maxWidth: 320, marginBottom: 14 }} placeholder="🔍 Search laptops..." value={laptopSearch} onChange={e => setLaptopSearch(e.target.value)} />

              <div style={{ ...S.card, padding: 0, overflow: "hidden" }}>
                <div className="table-scroll">
                  <table style={{ width: "100%", borderCollapse: "collapse" }}>
                    <thead>
                      <tr style={{ borderBottom: "1px solid var(--border)", background: "var(--hover-bg)" }}>
                        {["Name", "Serial", "Model", "RAM", "Location", "Assigned To", "Status", "Actions"].map(h => (
                          <th key={h} style={S.th}>{h}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {filteredLaptops.length === 0 && <tr><td colSpan="8" style={{ padding: 32, textAlign: "center", color: "var(--text-muted)" }}>No laptops found</td></tr>}
                      {filteredLaptops.map(l => (
                        <tr key={l.id} className="row-hover" style={{ borderBottom: "1px solid var(--border)" }}>
                          <td style={S.td}>{editId === l.id ? <input style={S.editInput} value={editName} onChange={e => setEditName(e.target.value)} /> : <span style={{ fontWeight: 700, color: "var(--text-primary)" }}>{l.name}</span>}</td>
                          <td style={S.td}>{editId === l.id ? <input style={S.editInput} value={editSerial} onChange={e => setEditSerial(e.target.value)} /> : <span style={{ fontFamily: "monospace", fontSize: 12, color: "var(--text-muted)" }}>{l.serial_number || "—"}</span>}</td>
                          <td style={S.td}>{editId === l.id ? <input style={S.editInput} value={editModel} onChange={e => setEditModel(e.target.value)} /> : l.model}</td>
                          <td style={S.td}>{editId === l.id
                            ? <select style={S.editInput} value={editRam} onChange={e => setEditRam(e.target.value)}>{["4","8","16","32","64"].map(r => <option key={r} value={r}>{r}GB</option>)}</select>
                            : <span style={{ background: "var(--accent-bg)", color: "var(--accent)", padding: "2px 8px", borderRadius: 6, fontSize: 12, fontWeight: 700 }}>{l.ram_gb}GB</span>}</td>
                          <td style={S.td}>{editId === l.id ? <input style={S.editInput} value={editLoc} onChange={e => setEditLoc(e.target.value)} /> : <span style={{ color: "var(--text-muted)", fontSize: 13 }}>{l.location || "—"}</span>}</td>
                          <td style={S.td}>{l.assigned_to ? <span style={{ fontSize: 13, fontWeight: 600, color: "var(--text-primary)" }}>👤 {l.assigned_to}</span> : <span style={{ color: "var(--text-muted)" }}>—</span>}</td>
                          <td style={S.td}><StatusBadge status={l.status} /></td>
                          <td style={S.td}>
                            <div style={{ display: "flex", gap: 5, flexWrap: "wrap" }}>
                              {editId === l.id ? (
                                <><button style={S.smBtn("#22c55e")} onClick={saveEdit}>Save</button><button style={S.smBtn("#9ca3af")} onClick={() => setEditId(null)}>Cancel</button></>
                              ) : (<>
                                <button style={S.smBtn("#6366f1")} onClick={() => startEdit(l)}>Edit</button>
                                {l.status === "available"   && <button style={S.smBtn("#f59e0b")} onClick={() => updateLaptopStatus(l.id, "maintenance")}>Maint.</button>}
                                {l.status === "available"   && <button style={S.smBtn("#60a5fa")} onClick={() => updateLaptopStatus(l.id, "with_us")}>With Us</button>}
                                {l.status === "maintenance" && <button style={S.smBtn("#22c55e")} onClick={() => updateLaptopStatus(l.id, "available")}>Restore</button>}
                                {l.status === "with_us"     && <button style={S.smBtn("#22c55e")} onClick={() => updateLaptopStatus(l.id, "available")}>Restore</button>}
                                {l.status === "in_use" && l.assignment_id && <button style={S.smBtn("#ef4444")} onClick={() => returnLaptop(l.assignment_id, l.name)}>↩ Return</button>}
                                <button style={S.smBtn("#6b7280")} onClick={() => deleteLaptop(l.id, l.name)}>Del</button>
                              </>)}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* ══════════ USERS PAGE ══════════ */}
          {page === "users" && (
            <div>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 20 }}>
                <div>
                  <h1 style={{ fontSize: 26, fontWeight: 800, color: "var(--text-primary)", margin: 0, letterSpacing: "-0.03em" }}>Users</h1>
                  <p style={{ color: "var(--text-muted)", margin: "4px 0 0", fontSize: 14 }}>{users.length} employees</p>
                </div>
                <button onClick={() => setShowAddUser(!showAddUser)} style={S.primaryBtn}>{showAddUser ? "× Cancel" : "+ Add User"}</button>
              </div>

              {showAddUser && (
                <div style={{ ...S.card, border: "2px solid var(--accent-bg)" }}>
                  <div style={{ fontWeight: 700, color: "var(--text-primary)", marginBottom: 14, fontSize: 14 }}>New Employee</div>
                  <div className="rg" style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 12, marginBottom: 12 }}>
                    <div><label style={S.label}>Full Name *</label><input style={S.input} placeholder="e.g. Ravi Kumar" value={newUserName} onChange={e => setNewUserName(e.target.value)} /></div>
                    <div><label style={S.label}>Employee ID</label><input style={S.input} placeholder="e.g. EMP001" value={newUserId} onChange={e => setNewUserId(e.target.value)} /></div>
                    <div><label style={S.label}>Phone</label><input style={S.input} placeholder="e.g. 9876543210" value={newUserPhone} onChange={e => setNewUserPhone(e.target.value)} /></div>
                    <div><label style={S.label}>Email *</label><input style={S.input} placeholder="ravi@company.com" value={newUserEmail} onChange={e => setNewUserEmail(e.target.value)} /></div>
                    <div><label style={S.label}>Department *</label><input style={S.input} placeholder="e.g. Engineering" value={newUserDept} onChange={e => setNewUserDept(e.target.value)} /></div>
                    <div style={{ display: "flex", alignItems: "flex-end" }}><button onClick={addUser} style={{ ...S.primaryBtn, width: "100%" }}>Add Employee</button></div>
                  </div>
                </div>
              )}

              <div style={{ ...S.card, padding: 0, overflow: "hidden" }}>
                <div className="table-scroll">
                  <table style={{ width: "100%", borderCollapse: "collapse" }}>
                    <thead>
                      <tr style={{ borderBottom: "1px solid var(--border)", background: "var(--hover-bg)" }}>
                        {["Emp ID", "Name", "Phone", "Email", "Department", "Laptop", "Actions"].map(h => (
                          <th key={h} style={S.th}>{h}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {users.length === 0 && <tr><td colSpan="7" style={{ padding: 32, textAlign: "center", color: "var(--text-muted)" }}>No employees yet</td></tr>}
                      {users.map(u => (
                        <tr key={u.id} className="row-hover" style={{ borderBottom: "1px solid var(--border)" }}>
                          <td style={S.td}>{editUserId === u.id ? <input style={S.editInput} value={editUserUid} onChange={e => setEditUserUid(e.target.value)} /> : <span style={{ fontFamily: "monospace", fontSize: 12, color: "var(--text-muted)" }}>{u.user_id || "—"}</span>}</td>
                          <td style={S.td}>{editUserId === u.id ? <input style={S.editInput} value={editUserName} onChange={e => setEditUserName(e.target.value)} /> : <span style={{ fontWeight: 700, color: "var(--text-primary)" }}>{u.name}</span>}</td>
                          <td style={S.td}>{editUserId === u.id ? <input style={S.editInput} value={editUserPhone} onChange={e => setEditUserPhone(e.target.value)} /> : <span style={{ fontSize: 13, color: "var(--text-muted)" }}>{u.phone || "—"}</span>}</td>
                          <td style={S.td}>{editUserId === u.id ? <input style={S.editInput} value={editUserEmail} onChange={e => setEditUserEmail(e.target.value)} /> : <span style={{ fontSize: 13, color: "var(--text-muted)" }}>{u.email}</span>}</td>
                          <td style={S.td}>{editUserId === u.id ? <input style={S.editInput} value={editUserDept} onChange={e => setEditUserDept(e.target.value)} /> : <span style={{ background: "var(--accent-bg)", color: "var(--accent)", padding: "2px 8px", borderRadius: 6, fontSize: 12, fontWeight: 700 }}>{u.department}</span>}</td>
                          <td style={S.td}>
                            {u.current_laptop
                              ? <span style={{ background: "var(--red-bg)", color: "var(--red)", padding: "2px 8px", borderRadius: 6, fontSize: 12, fontWeight: 700 }}>💻 {u.current_laptop}</span>
                              : <span style={{ color: "var(--text-muted)", fontSize: 12 }}>None</span>}
                          </td>
                          <td style={S.td}>
                            <div style={{ display: "flex", gap: 5, flexWrap: "wrap" }}>
                              {editUserId === u.id ? (
                                <><button style={S.smBtn("#22c55e")} onClick={saveEditUser}>Save</button><button style={S.smBtn("#9ca3af")} onClick={() => setEditUserId(null)}>Cancel</button></>
                              ) : (<>
                                <button style={S.smBtn("#6366f1")} onClick={() => startEditUser(u)}>Edit</button>
                                {!u.current_laptop && <button style={S.smBtn("#22c55e")} onClick={() => openAssignForUser(u)}>+ Assign</button>}
                                {u.current_laptop && u.current_assignment_id && <button style={S.smBtn("#ef4444")} onClick={() => returnFromUser(u.current_assignment_id, u.current_laptop, u.name)}>↩ Return</button>}
                                <button style={S.smBtn("#6b7280")} onClick={() => deleteUser(u.id, u.name)}>Del</button>
                              </>)}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* ══════════ REPORTS PAGE ══════════ */}
          {page === "reports" && reports && (
            <div>
              <div style={{ marginBottom: 20 }}>
                <h1 style={{ fontSize: 26, fontWeight: 800, color: "var(--text-primary)", margin: 0, letterSpacing: "-0.03em" }}>Reports</h1>
                <p style={{ color: "var(--text-muted)", margin: "4px 0 0", fontSize: 14 }}>Assignment history and analytics</p>
              </div>

              {/* Stats */}
              <div className="rg" style={{ display: "grid", gridTemplateColumns: "repeat(3,1fr)", gap: 16, marginBottom: 24 }}>
                {[
                  { label: "Total Assignments", value: reports.total_assignments, color: "var(--accent)", icon: "📋" },
                  { label: "Active Now",         value: reports.active_now,        color: "var(--red)",   icon: "🔴" },
                  { label: "Completed",          value: reports.completed,         color: "var(--green)", icon: "✅" },
                ].map(c => (
                  <div key={c.label} className="card-hover" style={{ ...S.card, marginBottom: 0, display: "flex", alignItems: "center", gap: 16 }}>
                    <div style={{ fontSize: 28 }}>{c.icon}</div>
                    <div>
                      <div style={{ fontSize: 13, color: "var(--text-muted)", fontWeight: 500, marginBottom: 4 }}>{c.label}</div>
                      <div style={{ fontSize: 34, fontWeight: 800, color: c.color, lineHeight: 1 }}>{c.value}</div>
                    </div>
                  </div>
                ))}
              </div>

              {/* Charts */}
              {(reports.top_laptops.length > 0 || reports.by_user.length > 0) && (
                <div className="rg" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16, marginBottom: 20 }}>
                  <div style={S.card}>
                    <div style={{ fontWeight: 700, color: "var(--text-primary)", fontSize: 14, marginBottom: 12 }}>📊 Top Laptops by Usage</div>
                    <BarChart data={reports.top_laptops} valueKey="count" labelKey="laptop__name" color="#6366f1" dark={dark} />
                  </div>
                  <div style={S.card}>
                    <div style={{ fontWeight: 700, color: "var(--text-primary)", fontSize: 14, marginBottom: 12 }}>👤 Top Users by Assignments</div>
                    <BarChart data={reports.by_user} valueKey="count" labelKey="user__name" color="#22c55e" dark={dark} />
                  </div>
                </div>
              )}

              {/* Laptop History Filter */}
              <div style={{ ...S.card, display: "flex", alignItems: "center", gap: 14, flexWrap: "wrap" }}>
                <div style={{ fontWeight: 700, color: "var(--text-primary)", fontSize: 14, whiteSpace: "nowrap" }}>🔍 Laptop History</div>
                <select style={{ ...S.input, maxWidth: 280 }} value={selectedLaptopId} onChange={e => { setSelectedLaptopId(e.target.value); loadLaptopHistory(e.target.value); }}>
                  <option value="">-- Select a laptop --</option>
                  {reports.laptops_list.map(l => <option key={l.id} value={l.id}>{l.name} — {l.model}</option>)}
                </select>
                {laptopHistory && <span style={{ fontSize: 13, color: "var(--text-muted)" }}>{laptopHistory.total} assignments found</span>}
              </div>

              {/* Laptop History Table */}
              {historyLoading && <div style={{ ...S.card, textAlign: "center", padding: 24, color: "var(--text-muted)" }}>Loading...</div>}
              {laptopHistory && !historyLoading && (
                <div style={{ ...S.card, padding: 0, overflow: "hidden", marginBottom: 20 }}>
                  <div style={{ padding: "14px 18px", borderBottom: "1px solid var(--border)", display: "flex", alignItems: "center", gap: 10 }}>
                    <span style={{ fontWeight: 700, color: "var(--text-primary)", fontSize: 15 }}>💻 {laptopHistory.laptop}</span>
                    <span style={{ fontSize: 13, color: "var(--text-muted)" }}>{laptopHistory.model}</span>
                  </div>
                  <div className="table-scroll">
                    <table style={{ width: "100%", borderCollapse: "collapse" }}>
                      <thead>
                        <tr style={{ borderBottom: "1px solid var(--border)", background: "var(--hover-bg)" }}>
                          {["User", "Emp ID", "Department", "Start", "End", "Status", "Returned"].map(h => <th key={h} style={S.th}>{h}</th>)}
                        </tr>
                      </thead>
                      <tbody>
                        {laptopHistory.history.length === 0 && <tr><td colSpan="7" style={{ padding: 24, textAlign: "center", color: "var(--text-muted)" }}>No history yet</td></tr>}
                        {laptopHistory.history.map(a => (
                          <tr key={a.id} className="row-hover" style={{ borderBottom: "1px solid var(--border)" }}>
                            <td style={S.td}><span style={{ fontWeight: 700, color: "var(--text-primary)" }}>{a.user}</span></td>
                            <td style={S.td}><span style={{ fontFamily: "monospace", fontSize: 12, color: "var(--text-muted)" }}>{a.user_id}</span></td>
                            <td style={S.td}><span style={{ background: "var(--accent-bg)", color: "var(--accent)", padding: "2px 8px", borderRadius: 6, fontSize: 12, fontWeight: 700 }}>{a.department}</span></td>
                            <td style={S.td}><div style={{ fontSize: 12 }}>{a.start_date}</div><div style={{ fontSize: 12, color: "var(--accent)", fontFamily: "monospace" }}>{formatTime12(a.start_time)}</div></td>
                            <td style={S.td}><div style={{ fontSize: 12 }}>{a.end_date}</div><div style={{ fontSize: 12, color: "var(--red)", fontFamily: "monospace" }}>{formatTime12(a.end_time)}</div></td>
                            <td style={S.td}><StatusBadge status={a.status} /></td>
                            <td style={S.td}><span style={{ fontSize: 12, color: "var(--text-muted)" }}>{a.returned_at}</span></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* Full History Tabs */}
              <div style={{ display: "flex", gap: 4, marginBottom: 16, background: "var(--border)", padding: 4, borderRadius: 10, width: "fit-content" }}>
                {[{ id: "history", label: "All History" }, { id: "top_laptops", label: "Top Laptops" }, { id: "by_user", label: "By User" }].map(tab => (
                  <button key={tab.id} onClick={() => setReportTab(tab.id)}
                    style={{ border: "none", padding: "7px 16px", borderRadius: 7, cursor: "pointer", fontSize: 13, fontWeight: 600, background: reportTab === tab.id ? "var(--card-bg)" : "transparent", color: reportTab === tab.id ? "var(--text-primary)" : "var(--text-muted)", boxShadow: reportTab === tab.id ? "var(--shadow)" : "none", transition: "all 0.15s" }}>
                    {tab.label}
                  </button>
                ))}
              </div>

              <div style={{ ...S.card, padding: 0, overflow: "hidden" }}>
                <div className="table-scroll">
                  <table style={{ width: "100%", borderCollapse: "collapse" }}>
                    {reportTab === "history" && (<>
                      <thead><tr style={{ borderBottom: "1px solid var(--border)", background: "var(--hover-bg)" }}>
                        {["Laptop", "User", "Dept", "Start", "End", "Status", "Returned"].map(h => <th key={h} style={S.th}>{h}</th>)}
                      </tr></thead>
                      <tbody>
                        {reports.history.length === 0 && <tr><td colSpan="7" style={{ padding: 32, textAlign: "center", color: "var(--text-muted)" }}>No assignments yet</td></tr>}
                        {reports.history.map(a => (
                          <tr key={a.id} className="row-hover" style={{ borderBottom: "1px solid var(--border)" }}>
                            <td style={S.td}><span style={{ fontWeight: 700, color: "var(--text-primary)" }}>{a.laptop}</span><br /><span style={{ fontSize: 11, color: "var(--text-muted)" }}>{a.model}</span></td>
                            <td style={S.td}>{a.user}</td>
                            <td style={S.td}><span style={{ background: "var(--accent-bg)", color: "var(--accent)", padding: "2px 8px", borderRadius: 6, fontSize: 12, fontWeight: 700 }}>{a.department}</span></td>
                            <td style={S.td}><div style={{ fontSize: 12 }}>{a.start_date}</div><div style={{ fontSize: 12, color: "var(--accent)", fontFamily: "monospace" }}>{formatTime12(a.start_time)}</div></td>
                            <td style={S.td}><div style={{ fontSize: 12 }}>{a.end_date}</div><div style={{ fontSize: 12, color: "var(--red)", fontFamily: "monospace" }}>{formatTime12(a.end_time)}</div></td>
                            <td style={S.td}><StatusBadge status={a.status} /></td>
                            <td style={S.td}><span style={{ fontSize: 12, color: "var(--text-muted)" }}>{a.returned_at}</span></td>
                          </tr>
                        ))}
                      </tbody>
                    </>)}
                    {reportTab === "top_laptops" && (<>
                      <thead><tr style={{ borderBottom: "1px solid var(--border)", background: "var(--hover-bg)" }}>
                        {["#", "Laptop", "Model", "Times Used"].map(h => <th key={h} style={S.th}>{h}</th>)}
                      </tr></thead>
                      <tbody>
                        {reports.top_laptops.map((l, i) => (
                          <tr key={i} className="row-hover" style={{ borderBottom: "1px solid var(--border)" }}>
                            <td style={S.td}><span style={{ fontWeight: 800, color: "var(--text-muted)", fontSize: 15 }}>#{i + 1}</span></td>
                            <td style={S.td}><span style={{ fontWeight: 700, color: "var(--text-primary)" }}>{l.laptop__name}</span></td>
                            <td style={S.td}>{l.laptop__model}</td>
                            <td style={S.td}><span style={{ background: "var(--accent-bg)", color: "var(--accent)", padding: "3px 10px", borderRadius: 20, fontSize: 13, fontWeight: 700 }}>{l.count}×</span></td>
                          </tr>
                        ))}
                      </tbody>
                    </>)}
                    {reportTab === "by_user" && (<>
                      <thead><tr style={{ borderBottom: "1px solid var(--border)", background: "var(--hover-bg)" }}>
                        {["User", "Department", "Total"].map(h => <th key={h} style={S.th}>{h}</th>)}
                      </tr></thead>
                      <tbody>
                        {reports.by_user.map((u, i) => (
                          <tr key={i} className="row-hover" style={{ borderBottom: "1px solid var(--border)" }}>
                            <td style={S.td}><span style={{ fontWeight: 700, color: "var(--text-primary)" }}>{u.user__name}</span></td>
                            <td style={S.td}><span style={{ background: "var(--accent-bg)", color: "var(--accent)", padding: "2px 8px", borderRadius: 6, fontSize: 12, fontWeight: 700 }}>{u.user__department}</span></td>
                            <td style={S.td}><span style={{ background: "var(--green-bg)", color: "var(--green)", padding: "3px 10px", borderRadius: 20, fontSize: 13, fontWeight: 700 }}>{u.count}×</span></td>
                          </tr>
                        ))}
                      </tbody>
                    </>)}
                  </table>
                </div>
              </div>
            </div>
          )}

        </main>
      </div>
    </>
  );
}