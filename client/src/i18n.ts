import type { LanguageCode } from '../../shared/types';

export interface UiTranslations {
  appTitle: string;
  appSubtitle: string;
  cctvLive: string;
  reconnecting: string;
  cash: string;
  cashHint: string;
  mrr: string;
  mrrHint: string;
  efficiency: string;
  resume: string;
  pause: string;
  gateLabel: string;
  gateBoard: string;
  gateAuto: string;
  simModeReal: string;
  simModeDev: string;
  directiveBtn: string;
  liveLlm: string;
  offlineRules: string;
  resetTooltip: string;
  loadingTelemetry: string;

  // CCTV Panel
  quadMatrixHud: string;
  quadBtn: string;
  ptzTracking: string;
  trackEmployee: string;
  rgbMode: string;
  nightMode: string;
  contrastMode: string;
  crtBtn: string;
  walkingLabel: string;
  activeWorkLabel: string;
  meetingLabel: string;
  lockedLabel: string;
  cctvHint: string;

  // Sidebar Tabs & Sections
  tabComms: string;
  tabTasks: string;
  tabGates: string;
  tabOrgBi: string;
  companyDirectives: string;
  taskPipeline: string;
  artifactsSuffix: string;
  noApprovals: string;
  requestedBy: string;
  approveDeploy: string;
  reject: string;
  cfoPulse: string;
  margin: string;
  monthlyBurn: string;
  leads: string;
  compute: string;
  supportQueue: string;
  activeSuffix: string;

  // Agent Inspector
  stateLabel: string;
  energyLabel: string;
  doneLabel: string;
  currentFocus: string;
  tabLaptopScreen: string;
  tabWorkLogs: string;
  tabDirectChat: string;
  focusLaptop3dBtn: string;
  laptopStandbyHint: string;
  noWorkLogs: string;
  liveStreamTitle: string;
  logsToggleBtn: string;
  chatEmptyHint: string;
  messagePlaceholder: string;

  // Modals
  directiveModalTitle: string;
  directiveTitleLabel: string;
  directiveTitlePlaceholder: string;
  directiveObjLabel: string;
  directiveObjPlaceholder: string;
  priorityLabel: string;
  budgetLabel: string;
  cancel: string;
  dispatching: string;
  dispatchBtn: string;

  llmModalTitle: string;
  modeOllama: string;
  modeClaude: string;
  modeRemote: string;
  modeOffline: string;
  keyStoredBadge: string;
  ollamaStatusLabel: string;
  checkingOllama: string;
  connectedLabel: string;
  modelsSuffix: string;
  unreachableFallback: string;
  endpointUrlLabel: string;
  modelNameLabel: string;
  apiKeyLabel: string;
  saving: string;
  saveBrainBtn: string;

  statusPrefix: string;
  domainPrefix: string;
  noDeliverables: string;
  boardObserver: string;
  allDepartments: string;
  allFilter: string;

  // Real Project Simulation & Directive Info
  realProjectsTitle: string;
  realProjectsEmptyHint: string;
  directiveExplain: string;
  createRealOutputLabel: string;
  openLivePreview: string;
  downloadZip: string;
  deployDocker: string;
  stopDocker: string;
  deployingDocker: string;
  openContainer: string;
  leadsCapturedLabel: string;
  generatedFilesLabel: string;
  qaBadge: string;
  secBadge: string;
  gitPrTitle: string;
  dockerReadyLabel: string;
  dockerOfflineLabel: string;
}

export const TRANSLATIONS: Record<LanguageCode, UiTranslations> = {
  en: {
    appTitle: 'AI VIRTUAL COMPANY',
    appSubtitle: 'Full Autopilot Operations · 22 Autonomous AI Employees',
    cctvLive: 'CCTV LIVE',
    reconnecting: 'RECONNECTING',
    cash: 'Cash:',
    cashHint: 'Company bank cash balance available to fund operations.',
    mrr: 'MRR:',
    mrrHint: 'Monthly Recurring Revenue earned each month from products & leads.',
    efficiency: 'Efficiency:',
    resume: 'Resume',
    pause: 'Pause',
    gateLabel: 'Gate:',
    gateBoard: 'Board',
    gateAuto: 'Auto',
    simModeReal: 'Mode: Real',
    simModeDev: 'Mode: Dev Sim',
    directiveBtn: 'Directive',
    liveLlm: 'Live LLM',
    offlineRules: 'Offline Rules',
    resetTooltip: 'Reset Virtual Company State',
    loadingTelemetry: 'INITIALIZING CCTV SURVEILLANCE & AI WORKFORCE TELEMETRY...',

    quadMatrixHud: 'QUAD MATRIX // 4-CH LIVE',
    quadBtn: 'Quad 2x2',
    ptzTracking: 'PTZ Tracking',
    trackEmployee: 'Track Employee',
    rgbMode: 'RGB',
    nightMode: 'IR Night',
    contrastMode: 'Contrast',
    crtBtn: 'CRT',
    walkingLabel: 'WALKING:',
    activeWorkLabel: 'ACTIVE WORK:',
    meetingLabel: 'MEETING:',
    lockedLabel: 'LOCKED:',
    cctvHint: 'Drag to Pan/Tilt · Scroll to Zoom · Click any AI Employee to Inspect',

    tabComms: 'Comms',
    tabTasks: 'Tasks',
    tabGates: 'Gates',
    tabOrgBi: 'Org & BI',
    companyDirectives: 'Company Directives',
    taskPipeline: 'Autonomous Task Pipeline',
    artifactsSuffix: 'artifacts',
    noApprovals:
      'No approval gates queued yet. High-impact deployments & budget changes appear here when Board Gate is enabled.',
    requestedBy: 'Requested by',
    approveDeploy: 'Approve Deploy',
    reject: 'Reject',
    cfoPulse: 'CFO Financial & BI Pulse',
    margin: 'Margin',
    monthlyBurn: 'Monthly Burn',
    leads: 'Leads',
    compute: 'Compute',
    supportQueue: 'Customer Support Queue',
    activeSuffix: 'active',

    stateLabel: 'STATE',
    energyLabel: 'ENERGY',
    doneLabel: 'DONE',
    currentFocus: 'Current Focus:',
    tabLaptopScreen: 'Laptop Screen',
    tabWorkLogs: 'Live Logs',
    tabDirectChat: 'Chat',
    focusLaptop3dBtn: 'Zoom 3D Screen',
    laptopStandbyHint: 'Workstation idle — standing by for next assigned sprint or CLI command.',
    noWorkLogs: 'Standing by — work logs stream here as soon as a task starts.',
    liveStreamTitle: 'LIVE AGENT WORK STREAM',
    logsToggleBtn: 'LOGS',
    chatEmptyHint: 'Send a direct instruction or ask for a live status report.',
    messagePlaceholder: 'Message',

    directiveModalTitle: 'Issue New Company Directive',
    directiveTitleLabel: 'Directive Title',
    directiveTitlePlaceholder: 'e.g. Launch Enterprise Billing Portal v2',
    directiveObjLabel: 'Strategic Objectives',
    directiveObjPlaceholder: 'Scope for Engineering, UI/UX, Security, QA, Marketing & Finance...',
    priorityLabel: 'Priority',
    budgetLabel: 'Budget Allocation ($)',
    cancel: 'Cancel',
    dispatching: 'Dispatching...',
    dispatchBtn: 'Dispatch to C-Suite',

    llmModalTitle: 'AI Brain Configuration (Ollama Q4 / Claude / OpenAI)',
    modeOllama: 'Ollama Q4',
    modeClaude: 'Claude API',
    modeRemote: 'OpenAI / Compat',
    modeOffline: 'Offline Rules',
    keyStoredBadge: 'API key stored in server memory (leave blank to keep existing)',
    ollamaStatusLabel: 'Local Ollama Status',
    checkingOllama: 'Checking localhost:11434...',
    connectedLabel: 'CONNECTED',
    modelsSuffix: 'models',
    unreachableFallback: 'UNREACHABLE (fallback active)',
    endpointUrlLabel: 'Endpoint Base URL',
    modelNameLabel: 'Model Name (Q4 default: qwen2.5-coder:3b or qwen2.5-coder:7b)',
    apiKeyLabel: 'API Key',
    saving: 'Applying...',
    saveBrainBtn: 'Save Brain Config',

    statusPrefix: 'Status:',
    domainPrefix: 'Domain:',
    noDeliverables:
      'Deliverable artifacts are generated automatically as the assigned AI specialists complete implementation, code review, QA, and security gates.',
    boardObserver: 'Board Observer (You)',
    allDepartments: 'All Departments',
    allFilter: 'all',

    realProjectsTitle: 'Real Project Outputs (From Board Directives)',
    realProjectsEmptyHint:
      'Issue a Directive from the top bar to dynamically generate real product files & a live web preview here.',
    directiveExplain:
      'As Board Observer, your Directive mobilizes the C-Suite (CEO, COO, CPO) to break work into specs, design, copy, code, QA, security audit, and DevOps deployment.',
    createRealOutputLabel: 'Build real web product & live preview in workspace',
    openLivePreview: 'Open Live Preview',
    downloadZip: 'Download .zip',
    deployDocker: 'Deploy Docker',
    stopDocker: 'Stop',
    deployingDocker: 'Deploying...',
    openContainer: 'Open Container',
    leadsCapturedLabel: 'Leads Captured:',
    generatedFilesLabel: 'Generated Files:',
    qaBadge: 'QA',
    secBadge: 'SEC',
    gitPrTitle: 'Local Git Repo & Pull Requests',
    dockerReadyLabel: 'Local Docker Ready',
    dockerOfflineLabel: 'Docker Daemon Offline',
  },
  id: {
    appTitle: 'PERUSAHAAN VIRTUAL AI',
    appSubtitle: 'Operasional Autopilot Penuh · 22 Karyawan AI Otonom',
    cctvLive: 'CCTV AKTIF',
    reconnecting: 'MENYAMBUNG...',
    cash: 'Kas:',
    cashHint: 'Saldo uang tunai perusahaan di bank untuk membiayai operasional & gaji.',
    mrr: 'MRR/Bln:',
    mrrHint: 'Monthly Recurring Revenue — total pendapatan rutin perusahaan setiap bulan.',
    efficiency: 'Efisiensi:',
    resume: 'Lanjutkan',
    pause: 'Jeda',
    gateLabel: 'Persetujuan:',
    gateBoard: 'Dewan',
    gateAuto: 'Otomatis',
    simModeReal: 'Mode: Nyata',
    simModeDev: 'Mode: Sim Dev',
    directiveBtn: 'Arahan',
    liveLlm: 'LLM Aktif',
    offlineRules: 'Aturan Offline',
    resetTooltip: 'Reset Status Perusahaan Virtual',
    loadingTelemetry: 'MENYIAPKAN PENGAWASAN CCTV & TELEMETRI KARYAWAN AI...',

    quadMatrixHud: 'MATRIKS QUAD // 4-KAMERA LANGSUNG',
    quadBtn: 'Quad 2x2',
    ptzTracking: 'Melacak PTZ',
    trackEmployee: 'Lacak Karyawan',
    rgbMode: 'RGB',
    nightMode: 'IR Malam',
    contrastMode: 'Kontras',
    crtBtn: 'CRT',
    walkingLabel: 'BERJALAN:',
    activeWorkLabel: 'BEKERJA:',
    meetingLabel: 'RAPAT:',
    lockedLabel: 'TERKUNCI:',
    cctvHint: 'Seret untuk Geser/Miring · Gulir untuk Zoom · Klik Karyawan AI untuk Inspeksi',

    tabComms: 'Komunikasi',
    tabTasks: 'Tugas',
    tabGates: 'Izin',
    tabOrgBi: 'Org & BI',
    companyDirectives: 'Arahan Perusahaan',
    taskPipeline: 'Alur Tugas Otonom',
    artifactsSuffix: 'artefak',
    noApprovals:
      'Belum ada antrean persetujuan. Deployment berisiko tinggi & perubahan anggaran muncul di sini saat Gate Dewan aktif.',
    requestedBy: 'Diajukan oleh',
    approveDeploy: 'Setujui Deploy',
    reject: 'Tolak',
    cfoPulse: 'Laporan Keuangan CFO & BI',
    margin: 'Margin',
    monthlyBurn: 'Biaya/Bln',
    leads: 'Prospek',
    compute: 'Komputasi',
    supportQueue: 'Antrean Layanan Pelanggan',
    activeSuffix: 'aktif',

    stateLabel: 'STATUS',
    energyLabel: 'ENERGI',
    doneLabel: 'SELESAI',
    currentFocus: 'Fokus Saat Ini:',
    tabLaptopScreen: 'Layar Laptop',
    tabWorkLogs: 'Log Live',
    tabDirectChat: 'Chat',
    focusLaptop3dBtn: 'Sorot Layar 3D',
    laptopStandbyHint: 'Laptop siaga — menunggu arahan sprint atau perintah terminal berikutnya.',
    noWorkLogs: 'Siaga — log aktivitas akan muncul otomatis saat tugas dimulai.',
    liveStreamTitle: 'LOG PEKERJAAN AGENT REALTIME',
    logsToggleBtn: 'LOG',
    chatEmptyHint: 'Kirim instruksi langsung atau minta laporan status terkini.',
    messagePlaceholder: 'Pesan ke',

    directiveModalTitle: 'Buat Arahan Perusahaan Baru',
    directiveTitleLabel: 'Judul Arahan',
    directiveTitlePlaceholder: 'mis. Luncurkan Portal Billing Enterprise v2',
    directiveObjLabel: 'Target Strategis',
    directiveObjPlaceholder: 'Cakupan untuk Engineering, UI/UX, Keamanan, QA, Pemasaran & Keuangan...',
    priorityLabel: 'Prioritas',
    budgetLabel: 'Alokasi Anggaran ($)',
    cancel: 'Batal',
    dispatching: 'Mengirim...',
    dispatchBtn: 'Kirim ke C-Suite',

    llmModalTitle: 'Konfigurasi Otak AI (Ollama Q4 / Claude / OpenAI)',
    modeOllama: 'Ollama Q4',
    modeClaude: 'Claude API',
    modeRemote: 'OpenAI / Compat',
    modeOffline: 'Aturan Offline',
    keyStoredBadge: 'API key tersimpan aman di server (kosongkan jika tidak diubah)',
    ollamaStatusLabel: 'Status Ollama Lokal',
    checkingOllama: 'Memeriksa localhost:11434...',
    connectedLabel: 'TERHUBUNG',
    modelsSuffix: 'model',
    unreachableFallback: 'TIDAK TERJANGKAU (mode cadangan aktif)',
    endpointUrlLabel: 'URL Endpoint Dasar',
    modelNameLabel: 'Nama Model (default Q4: qwen2.5-coder:3b atau qwen2.5-coder:7b)',
    apiKeyLabel: 'API Key',
    saving: 'Menyimpan...',
    saveBrainBtn: 'Simpan Konfigurasi AI',

    statusPrefix: 'Status:',
    domainPrefix: 'Domain:',
    noDeliverables:
      'Artefak hasil kerja dibuat otomatis saat spesialis AI menyelesaikan implementasi, review kode, QA, dan audit keamanan.',
    boardObserver: 'Pengawas Dewan (Anda)',
    allDepartments: 'Semua Departemen',
    allFilter: 'semua',

    realProjectsTitle: 'Output Proyek Real (Dari Arahan Dewan Pengawas)',
    realProjectsEmptyHint:
      'Buat Arahan baru di tombol atas agar tim AI membangun file produk nyata & live preview secara dinamis di sini.',
    directiveExplain:
      'Sebagai Dewan Pengawas, Arahan Anda menggerakkan C-Suite (CEO, COO, CPO) untuk memecah pekerjaan menjadi spesifikasi, desain, copy, kode, QA, audit keamanan, hingga deploy DevOps.',
    createRealOutputLabel: 'Bangun produk web nyata & live preview di workspace',
    openLivePreview: 'Buka Live Preview',
    downloadZip: 'Unduh .zip',
    deployDocker: 'Deploy Docker',
    stopDocker: 'Hentikan',
    deployingDocker: 'Mendeploy...',
    openContainer: 'Buka Container',
    leadsCapturedLabel: 'Prospek Masuk:',
    generatedFilesLabel: 'File Dihasilkan:',
    qaBadge: 'QA',
    secBadge: 'SEC',
    gitPrTitle: 'Repo Git Lokal & Pull Request',
    dockerReadyLabel: 'Docker Lokal Aktif',
    dockerOfflineLabel: 'Daemon Docker Offline',
  },
};
