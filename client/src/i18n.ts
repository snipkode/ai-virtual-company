import type {
  DeliverableArtifact,
  DepartmentId,
  LanguageCode,
  RealProjectState,
  SdlcStageId,
  TaskDomain,
  TaskPriority,
  TaskStatus,
} from '../../shared/types';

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
  haltWork: string;
  resumeWork: string;
  gateLabel: string;
  gateBoard: string;
  gateAuto: string;
  simModeReal: string;
  simModeDev: string;
  directiveBtn: string;
  agentBtn: string;
  agentModalTitle: string;
  agentExplain: string;
  agentPromptLabel: string;
  agentPromptPlaceholder: string;
  agentSlugLabel: string;
  agentModelPlaceholder: string;
  agentRunBtn: string;
  agentCancelBtn: string;
  agentHistory: string;
  agentNoTasks: string;
  agentDisabledHint: string;
  agentVerifyBtn: string;
  agentDeployBtn: string;
  agentGitPushBtn: string;
  agentActionOk: string;
  agentActionFailed: string;
  agentLiveLog: string;
  detailsShowBtn: string;
  detailsHideBtn: string;
  cameraMenuTitle: string;
  settingsBtn: string;
  loadOlderMessages: string;
  loadingOlderMessages: string;
  taskViewAll: string;
  agentExecutorLabel: string;
  newAgentTaskBtn: string;
  legacyTasksBtn: string;
  directivesReadOnlyHint: string;
  liveLlm: string;
  offlineRules: string;
  resetTooltip: string;
  loadingTelemetry: string;

  // CCTV Panel
  quadMatrixHud: string;
  quadBtn: string;
  ptzTracking: string;
  followChase: string;
  followFirstPerson: string;
  trackEmployee: string;
  ghostCamChase: string;
  ghostCamFirstPerson: string;
  ghostCamOrbit: string;
  ghostLiftUpBtn: string;
  ghostLiftDownBtn: string;
  elevatorLabel: string;
  elevatorNextBtn: string;
  rgbMode: string;
  nightMode: string;
  contrastMode: string;
  crtBtn: string;
  hdBtn: string;
  roofFullBtn: string;
  roofGlassBtn: string;
  roofOpenBtn: string;
  atmosNightBtn: string;
  atmosSunsetBtn: string;
  atmosDayBtn: string;
  atmosAutoBtn: string;
  audioBtn: string;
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
  tabSdlc: string;
  sdlcTitle: string;
  sdlcEmpty: string;
  sdlcServices: string;
  sdlcDatabase: string;
  sdlcReviewer: string;
  sdlcPending: string;
  sdlcApproved: string;
  sdlcRejected: string;
  sdlcGateHint: string;
  sdlcStageLabels: Record<SdlcStageId, string>;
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
  modeOpencode: string;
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
  viewLogsBtn: string;
  containersBtn: string;
  pruneExitedBtn: string;
  pushRemoteBtn: string;
  invoiceBtn: string;
  buildConsoleBtn: string;
  openFullPopupBtn: string;
  revisionBtn: string;
  continueDevTitle: string;
  revisionPlaceholder: string;
  submitRevisionBtn: string;
  revisingBtn: string;
  revisionTargetLabel: string;
  allProjectFilesLabel: string;
  roleBoardAdmin: string;
  roleClientPortal: string;
  loginTitle: string;
  loginSubtitle: string;
  loginTokenLabel: string;
  loginBtn: string;
  logoutBtn: string;
  clientReadOnlyHint: string;
  payInvoiceBtn: string;
  invoicePaidLabel: string;
  controlsBtn: string;
  hideTopBar: string;
  showTopBar: string;
  hideSidebar: string;
  showSidebar: string;
  enterFullscreen: string;
  exitFullscreen: string;
  noTasksHint: string;
  ghostModeBtn: string;
  ghostModeActive: string;
  ghostHudPrefix: string;
  ghostControlsHint: string;
  ghostCorridorLabel: string;
  ghostJumpBtn: string;
  agentJumpBtn: string;
  voiceRecordStart: string;
  voiceRecordStop: string;
  voiceListening: string;
  voiceUnsupported: string;
  noCommsHint: string;
  taskStatusLabels: Record<TaskStatus, string>;
  taskDomainLabels: Record<TaskDomain, string>;
  priorityLabels: Record<TaskPriority, string>;
  projectStageLabels: Record<RealProjectState['stage'], string>;
  deliverableKindLabels: Record<DeliverableArtifact['kind'], string>;
  departmentLabels: Record<DepartmentId | 'all', string>;
  helpBtn: string;
  helpModalTitle: string;
  helpCctvSection: string;
  helpDragPan: string;
  helpScrollZoom: string;
  helpClickAgent: string;
  helpQuadMode: string;
  helpGhostSection: string;
  helpGhostWalk: string;
  helpGhostSprint: string;
  helpGhostJump: string;
  helpGhostLook: string;
  helpGhostExit: string;
  helpCloseBtn: string;
}

export const TRANSLATIONS: Record<LanguageCode, UiTranslations> = {
  en: {
    appTitle: 'AI VIRTUAL COMPANY',
    appSubtitle: 'Full Autopilot Operations · 25 Autonomous AI Employees',
    cctvLive: 'CCTV LIVE',
    reconnecting: 'RECONNECTING',
    cash: 'Cash:',
    cashHint: 'Company bank cash balance available to fund operations.',
    mrr: 'MRR:',
    mrrHint: 'Monthly Recurring Revenue earned each month from products & leads.',
    efficiency: 'Efficiency:',
    resume: 'Resume',
    pause: 'Pause',
    haltWork: 'Stop work',
    resumeWork: 'Resume work',
    gateLabel: 'Gate:',
    gateBoard: 'Board',
    gateAuto: 'Auto',
    simModeReal: 'Mode: Real',
    simModeDev: 'Mode: Dev Sim',
    directiveBtn: 'Directive',
    agentBtn: 'Agent Code',
    agentModalTitle: 'Agentic Code Generation (OpenCode)',
    agentExplain:
      "Runs the local OpenCode agent inside a workspace project with this app's MCP servers attached (git/gh, sqlite, docker, filesystem). Output streams live.",
    agentPromptLabel: 'Task prompt',
    agentPromptPlaceholder: 'e.g. Add a health endpoint and a README section explaining how to run it',
    agentSlugLabel: 'Project workspace (slug)',
    agentModelPlaceholder: 'Model override (optional, provider/model)',
    agentRunBtn: 'Run Agent',
    agentCancelBtn: 'Cancel',
    agentHistory: 'Tasks',
    agentNoTasks: 'No agent tasks yet.',
    agentDisabledHint: 'Agent runner is disabled on the server. Set AGENT_RUNNER_ENABLED=true to enable.',
    agentVerifyBtn: 'Verify',
    agentDeployBtn: 'Deploy Docker',
    agentGitPushBtn: 'Git Push',
    agentActionOk: 'OK',
    agentActionFailed: 'Failed',
    agentLiveLog: 'Live output',
    detailsShowBtn: 'Details',
    detailsHideBtn: 'Hide details',
    cameraMenuTitle: 'CCTV Camera',
    settingsBtn: 'Settings',
    loadOlderMessages: 'Load older messages',
    loadingOlderMessages: 'Loading older messages…',
    taskViewAll: 'All',
    agentExecutorLabel: 'Code Executor',
    newAgentTaskBtn: 'New task',
    legacyTasksBtn: 'Legacy simulation tasks',
    directivesReadOnlyHint: 'Read-only · progress from Agent Code',
    liveLlm: 'Live LLM',
    offlineRules: 'Brain Planner · Offline',
    resetTooltip: 'Reset Virtual Company State',
    loadingTelemetry: 'INITIALIZING CCTV SURVEILLANCE & AI WORKFORCE TELEMETRY...',

    quadMatrixHud: 'QUAD MATRIX // 4-CH LIVE',
    quadBtn: 'Quad 2x2',
    ptzTracking: 'PTZ Lock',
    followChase: '3rd Follow',
    followFirstPerson: '1st POV',
    trackEmployee: 'Follow View',
    ghostCamChase: '3rd Follow',
    ghostCamFirstPerson: '1st POV',
    ghostCamOrbit: 'Free Orbit',
    ghostLiftUpBtn: 'Lift → Rooftop (E)',
    ghostLiftDownBtn: 'Lift → 1F Office (E)',
    elevatorLabel: 'ELEVATOR FLOOR',
    elevatorNextBtn: 'Next (E)',
    rgbMode: 'RGB',
    nightMode: 'IR Night',
    contrastMode: 'Contrast',
    crtBtn: 'CRT',
    hdBtn: 'HD',
    roofFullBtn: 'Roof',
    roofGlassBtn: 'Glass Roof',
    roofOpenBtn: 'Open Top',
    atmosNightBtn: 'Night',
    atmosSunsetBtn: 'Sunset',
    atmosDayBtn: 'Day',
    atmosAutoBtn: '4D Auto',
    audioBtn: '3D Audio',
    walkingLabel: 'WALKING:',
    activeWorkLabel: 'ACTIVE WORK:',
    meetingLabel: 'MEETING:',
    lockedLabel: 'LOCKED:',
    cctvHint: 'Drag to Pan/Tilt · Scroll to Zoom · Click any AI Employee to Inspect',

    tabComms: 'Comms',
    tabTasks: 'Tasks',
    tabGates: 'Gates',
    tabOrgBi: 'Org & BI',
    tabSdlc: 'SDLC',
    sdlcTitle: 'Staged SDLC Reviews',
    sdlcEmpty:
      'No project is under review yet. Issue a directive to start the staged SDLC chain.',
    sdlcServices: 'Services',
    sdlcDatabase: 'Dummy database',
    sdlcReviewer: 'Reviewer',
    sdlcPending: 'Pending',
    sdlcApproved: 'Approved',
    sdlcRejected: 'Rejected',
    sdlcGateHint:
      'Stage gates flow from Board → CTO → CPO → Tech Lead → QA/Security → Release → DevOps. Final deployment stays blocked by the Board gate.',
    sdlcStageLabels: {
      board_approval: 'Board Approval',
      architecture: 'Architecture',
      planning: 'Planning',
      implementation: 'Implementation',
      code_review: 'Code Review',
      qa_security: 'QA & Security',
      release: 'Release',
      deployment: 'Deployment',
    },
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
    budgetLabel: 'Budget Allocation',
    cancel: 'Cancel',
    dispatching: 'Dispatching...',
    dispatchBtn: 'Dispatch to C-Suite',

    llmModalTitle: 'AI Brain Configuration (Ollama Q4 / Claude / OpenCode / OpenAI)',
    modeOllama: 'Ollama Q4',
    modeClaude: 'Claude API',
    modeOpencode: 'OpenCode AI',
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

    realProjectsTitle: 'Real Project Outputs',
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
    controlsBtn: 'Controls',
    hideTopBar: 'Fold Top Bar',
    showTopBar: 'Show Controls',
    hideSidebar: 'Hide Panel',
    showSidebar: 'Show Panel',
    enterFullscreen: 'Fullscreen',
    exitFullscreen: 'Exit Fullscreen',
    noTasksHint: 'No active tasks yet. Issue a Directive to mobilize the AI teams.',
    ghostModeBtn: 'Ghost Roam',
    ghostModeActive: 'Exit Ghost',
    ghostHudPrefix: 'GHOST OBSERVER',
    ghostControlsHint: 'WASD / Arrows: Walk · Space: Jump (2x / Hold Hop) · Shift: Sprint · Drag: Look',
    ghostCorridorLabel: 'CENTRAL CORRIDOR',
    ghostJumpBtn: 'JUMP',
    agentJumpBtn: 'Jump',
    voiceRecordStart: 'Record voice to text',
    voiceRecordStop: 'Stop recording',
    voiceListening: 'Listening...',
    voiceUnsupported: 'Voice recording is not supported in this browser',
    noCommsHint: 'No messages yet. Issue a Directive or send a message below to start talking.',
    viewLogsBtn: 'Logs',
    containersBtn: 'Containers',
    pruneExitedBtn: 'Prune Exited',
    pushRemoteBtn: 'Push Remote',
    invoiceBtn: 'Invoice',
    buildConsoleBtn: 'Live Stream',
    openFullPopupBtn: 'Full View',
    revisionBtn: 'Revision',
    continueDevTitle: 'Revision · Continue Development',
    revisionPlaceholder: 'Describe feature additions, layout updates, or fixes to apply to this project...',
    submitRevisionBtn: 'Run Revision',
    revisingBtn: 'Revising...',
    revisionTargetLabel: 'Target File',
    allProjectFilesLabel: 'Whole Project (Auto)',
    roleBoardAdmin: 'Board Admin',
    roleClientPortal: 'Client Portal',
    loginTitle: 'AI Virtual Company Portal Access',
    loginSubtitle: 'Sign in with your Board Admin or read-only Client Portal token.',
    loginTokenLabel: 'Access Token',
    loginBtn: 'Sign In',
    logoutBtn: 'Sign Out',
    clientReadOnlyHint: 'Client Portal (Read-Only) — live previews, PR builds, logs & invoices',
    payInvoiceBtn: 'Pay Link',
    invoicePaidLabel: 'PAID',
    taskStatusLabels: {
      backlog: 'Backlog',
      in_progress: 'In Progress',
      code_review: 'Code Review',
      qa_security: 'QA & Security',
      pending_approval: 'Pending Approval',
      done: 'Done',
      rejected: 'Rejected',
    },
    taskDomainLabels: {
      strategy: 'Strategy',
      product: 'Product',
      architecture: 'Architecture',
      design: 'UI/UX Design',
      database: 'Database',
      backend: 'Backend',
      frontend: 'Frontend',
      security: 'Security',
      qa: 'QA Testing',
      devops: 'DevOps',
      marketing: 'Marketing',
      finance: 'Finance',
      hr: 'HR & People',
      support: 'Support',
      compliance: 'Compliance & Legal',
    },
    priorityLabels: {
      critical: 'Critical',
      high: 'High',
      medium: 'Medium',
      low: 'Low',
    },
    projectStageLabels: {
      planning: 'Planning',
      design_copy: 'Design & Copy',
      building: 'Building',
      verifying: 'Verifying & QA',
      pending_deploy: 'Pending Deploy',
      live: 'Live',
    },
    deliverableKindLabels: {
      plan: 'Spec & Plan',
      code: 'Source Code',
      review: 'Code Review',
      qa_report: 'QA Report',
      security_audit: 'Security Audit',
      compliance_audit: 'Compliance Audit',
      campaign: 'Marketing',
      financial_report: 'Financial Report',
      hr_eval: 'HR Evaluation',
    },
    departmentLabels: {
      all: 'All',
      executive: 'Executive',
      engineering: 'Engineering',
      business: 'Business',
      compliance: 'Compliance',
    },
    helpBtn: 'Help',
    helpModalTitle: '3D Office Navigation & Controls Guide',
    helpCctvSection: 'CCTV Camera & Inspection',
    helpDragPan: 'Drag (Left / Right Mouse or Touch): Pan, orbit & tilt camera angle',
    helpScrollZoom: 'Scroll Wheel / Pinch: Zoom smoothly in and out',
    helpClickAgent: 'Click any AI Employee: Inspect 3D laptop screen, live logs & direct chat',
    helpQuadMode: 'Quad 2x2: Monitor 4 CCTV feeds at once; click any quadrant to maximize',
    helpGhostSection: 'Ghost Observer Mode (GTA-Style Roam)',
    helpGhostWalk: 'W A S D / Arrow Keys (or D-Pad): Walk across all rooms & pass through partitions',
    helpGhostSprint: 'Hold Shift: Sprint faster between departments',
    helpGhostJump: 'Space (or JUMP button): Jump · Press twice for Double Jump · Hold to hop continuously',
    helpGhostLook: 'Drag Mouse: Rotate third-person camera around your Ghost Avatar',
    helpGhostExit: 'Click CAM-01..05 or Exit Ghost to return to fixed CCTV feeds',
    helpCloseBtn: 'Got It',
  },
  id: {
    appTitle: 'PERUSAHAAN VIRTUAL AI',
    appSubtitle: 'Operasional Autopilot Penuh · 25 Karyawan AI Otonom',
    cctvLive: 'CCTV AKTIF',
    reconnecting: 'MENYAMBUNG...',
    cash: 'Kas:',
    cashHint: 'Saldo uang tunai perusahaan di bank untuk membiayai operasional & gaji.',
    mrr: 'MRR/Bln:',
    mrrHint: 'Monthly Recurring Revenue — total pendapatan rutin perusahaan setiap bulan.',
    efficiency: 'Efisiensi:',
    resume: 'Lanjutkan',
    pause: 'Jeda',
    haltWork: 'Hentikan kerja',
    resumeWork: 'Lanjutkan kerja',
    gateLabel: 'Persetujuan:',
    gateBoard: 'Dewan',
    gateAuto: 'Otomatis',
    simModeReal: 'Mode: Nyata',
    simModeDev: 'Mode: Sim Dev',
    directiveBtn: 'Arahan',
    agentBtn: 'Agent Code',
    agentModalTitle: 'Code Generation Agentik (OpenCode)',
    agentExplain:
      'Menjalankan agent OpenCode lokal di dalam workspace project dengan MCP server aplikasi ini terpasang (git/gh, sqlite, docker, filesystem). Output mengalir langsung.',
    agentPromptLabel: 'Prompt tugas',
    agentPromptPlaceholder: 'mis. Tambahkan endpoint health dan bagian README yang menjelaskan cara menjalankannya',
    agentSlugLabel: 'Workspace project (slug)',
    agentModelPlaceholder: 'Override model (opsional, provider/model)',
    agentRunBtn: 'Jalankan Agent',
    agentCancelBtn: 'Batalkan',
    agentHistory: 'Task',
    agentNoTasks: 'Belum ada task agent.',
    agentDisabledHint: 'Agent runner nonaktif di server. Atur AGENT_RUNNER_ENABLED=true untuk mengaktifkan.',
    agentVerifyBtn: 'Verifikasi',
    agentDeployBtn: 'Deploy Docker',
    agentGitPushBtn: 'Git Push',
    agentActionOk: 'OK',
    agentActionFailed: 'Gagal',
    agentLiveLog: 'Output langsung',
    detailsShowBtn: 'Detail',
    detailsHideBtn: 'Sembunyikan detail',
    cameraMenuTitle: 'Kamera CCTV',
    settingsBtn: 'Pengaturan',
    loadOlderMessages: 'Muat pesan lebih lama',
    loadingOlderMessages: 'Memuat pesan lebih lama…',
    taskViewAll: 'Semua',
    agentExecutorLabel: 'Pelaksana Kode',
    newAgentTaskBtn: 'Task baru',
    legacyTasksBtn: 'Tugas simulasi lama',
    directivesReadOnlyHint: 'Read-only · progres dari Agent Code',
    liveLlm: 'LLM Aktif',
    offlineRules: 'Brain Planner · Offline',
    resetTooltip: 'Reset Status Perusahaan Virtual',
    loadingTelemetry: 'MENYIAPKAN PENGAWASAN CCTV & TELEMETRI KARYAWAN AI...',

    quadMatrixHud: 'MATRIKS QUAD // 4-KAMERA LANGSUNG',
    quadBtn: 'Quad 2x2',
    ptzTracking: 'Kunci PTZ',
    followChase: 'Ikuti 3rd',
    followFirstPerson: '1st POV',
    trackEmployee: 'Ikuti Pandangan',
    ghostCamChase: 'Ikuti 3rd',
    ghostCamFirstPerson: '1st POV',
    ghostCamOrbit: 'Orbit Bebas',
    ghostLiftUpBtn: 'Naik Lift → Rooftop (E)',
    ghostLiftDownBtn: 'Turun Lift → 1F (E)',
    elevatorLabel: 'PILIH LANTAI LIFT',
    elevatorNextBtn: 'Berikutnya (E)',
    rgbMode: 'RGB',
    nightMode: 'IR Malam',
    contrastMode: 'Kontras',
    crtBtn: 'CRT',
    hdBtn: 'HD',
    roofFullBtn: 'Atap Full',
    roofGlassBtn: 'Atap Kaca',
    roofOpenBtn: 'Tanpa Atap',
    atmosNightBtn: 'Malam',
    atmosSunsetBtn: 'Senja',
    atmosDayBtn: 'Siang',
    atmosAutoBtn: '4D Auto',
    audioBtn: 'Audio 3D',
    walkingLabel: 'BERJALAN:',
    activeWorkLabel: 'BEKERJA:',
    meetingLabel: 'RAPAT:',
    lockedLabel: 'TERKUNCI:',
    cctvHint: 'Seret untuk Geser/Miring · Gulir untuk Zoom · Klik Karyawan AI untuk Inspeksi',

    tabComms: 'Komunikasi',
    tabTasks: 'Tugas',
    tabGates: 'Izin',
    tabOrgBi: 'Org & BI',
    tabSdlc: 'SDLC',
    sdlcTitle: 'Review SDLC Bertahap',
    sdlcEmpty:
      'Belum ada proyek dalam review. Terbitkan direktif untuk memulai alur SDLC bertahap.',
    sdlcServices: 'Layanan',
    sdlcDatabase: 'Database dummy',
    sdlcReviewer: 'Reviewer',
    sdlcPending: 'Menunggu',
    sdlcApproved: 'Disetujui',
    sdlcRejected: 'Ditolak',
    sdlcGateHint:
      'Gate tahap mengalir dari Dewan → CTO → CPO → Tech Lead → QA/Keamanan → Rilis → DevOps. Deploy final tetap diblokir oleh gate Dewan.',
    sdlcStageLabels: {
      board_approval: 'Persetujuan Dewan',
      architecture: 'Arsitektur',
      planning: 'Perencanaan',
      implementation: 'Implementasi',
      code_review: 'Code Review',
      qa_security: 'QA & Keamanan',
      release: 'Rilis',
      deployment: 'Deploy',
    },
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
    budgetLabel: 'Alokasi Anggaran',
    cancel: 'Batal',
    dispatching: 'Mengirim...',
    dispatchBtn: 'Kirim ke C-Suite',

    llmModalTitle: 'Konfigurasi Otak AI (Ollama Q4 / Claude / OpenCode / OpenAI)',
    modeOllama: 'Ollama Q4',
    modeClaude: 'Claude API',
    modeOpencode: 'OpenCode AI',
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

    realProjectsTitle: 'Output Proyek Real',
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
    controlsBtn: 'Kontrol',
    hideTopBar: 'Lipat Bar Atas',
    showTopBar: 'Buka Kontrol',
    hideSidebar: 'Lipat Panel',
    showSidebar: 'Buka Panel',
    enterFullscreen: 'Layar Penuh',
    exitFullscreen: 'Keluar Penuh',
    noTasksHint: 'Belum ada tugas aktif. Buat Arahan baru untuk menggerakkan tim AI.',
    ghostModeBtn: 'Mode Hantu',
    ghostModeActive: 'Keluar Hantu',
    ghostHudPrefix: 'PENGAWAS HANTU',
    ghostControlsHint: 'WASD / Panah: Jalan · Spasi: Loncat (2x / Tahan Loncat-Loncat) · Shift: Lari · Geser: Kamera',
    ghostCorridorLabel: 'KORIDOR UTAMA',
    ghostJumpBtn: 'LONCAT',
    agentJumpBtn: 'Loncat',
    voiceRecordStart: 'Rekam suara jadi teks',
    voiceRecordStop: 'Hentikan rekaman',
    voiceListening: 'Mendengarkan suara...',
    voiceUnsupported: 'Browser ini tidak mendukung rekam suara',
    noCommsHint: 'Belum ada percakapan. Buat Arahan atau kirim pesan di bawah untuk mulai bertanya.',
    viewLogsBtn: 'Log',
    containersBtn: 'Container',
    pruneExitedBtn: 'Bersihkan Exited',
    pushRemoteBtn: 'Push Remote',
    invoiceBtn: 'Invoice',
    buildConsoleBtn: 'Stream Live',
    openFullPopupBtn: 'Pop-up Penuh',
    revisionBtn: 'Revisi',
    continueDevTitle: 'Revisi · Lanjutkan Development',
    revisionPlaceholder: 'Jelaskan fitur baru, ubahan tampilan, atau perbaikan kode yang ingin dilanjutkan...',
    submitRevisionBtn: 'Jalankan Revisi',
    revisingBtn: 'Merevisi...',
    revisionTargetLabel: 'Target File',
    allProjectFilesLabel: 'Seluruh Proyek (Otomatis)',
    roleBoardAdmin: 'Board Admin',
    roleClientPortal: 'Portal Klien',
    loginTitle: 'Akses Portal Perusahaan Virtual AI',
    loginSubtitle: 'Masuk dengan token Board Admin atau token Portal Klien (read-only).',
    loginTokenLabel: 'Token Akses',
    loginBtn: 'Masuk Portal',
    logoutBtn: 'Keluar',
    clientReadOnlyHint: 'Portal Klien (Read-Only) — live preview, progress build, log & invoice',
    payInvoiceBtn: 'Bayar',
    invoicePaidLabel: 'LUNAS',
    taskStatusLabels: {
      backlog: 'Antrean',
      in_progress: 'Dikerjakan',
      code_review: 'Review Kode',
      qa_security: 'QA & Keamanan',
      pending_approval: 'Menunggu Izin',
      done: 'Selesai',
      rejected: 'Ditolak',
    },
    taskDomainLabels: {
      strategy: 'Strategi',
      product: 'Produk',
      architecture: 'Arsitektur',
      design: 'Desain UI/UX',
      database: 'Basis Data',
      backend: 'Backend',
      frontend: 'Frontend',
      security: 'Keamanan',
      qa: 'Pengujian QA',
      devops: 'DevOps',
      marketing: 'Pemasaran',
      finance: 'Keuangan',
      hr: 'SDM & HR',
      support: 'Dukungan',
      compliance: 'Kepatuhan & Legal',
    },
    priorityLabels: {
      critical: 'Kritis',
      high: 'Tinggi',
      medium: 'Sedang',
      low: 'Rendah',
    },
    projectStageLabels: {
      planning: 'Perencanaan',
      design_copy: 'Desain & Copy',
      building: 'Pengembangan',
      verifying: 'Verifikasi & QA',
      pending_deploy: 'Siap Deploy',
      live: 'Aktif Live',
    },
    deliverableKindLabels: {
      plan: 'Rencana & Spesifikasi',
      code: 'Kode Sumber',
      review: 'Review Kode',
      qa_report: 'Laporan QA',
      security_audit: 'Audit Keamanan',
      compliance_audit: 'Audit Kepatuhan',
      campaign: 'Pemasaran',
      financial_report: 'Laporan Keuangan',
      hr_eval: 'Evaluasi SDM',
    },
    departmentLabels: {
      all: 'Semua',
      executive: 'Eksekutif',
      engineering: 'Engineering',
      business: 'Bisnis',
      compliance: 'Kepatuhan',
    },
    helpBtn: 'Bantuan',
    helpModalTitle: 'Panduan Navigasi & Kontrol Kantor 3D',
    helpCctvSection: 'Kamera CCTV & Inspeksi Karyawan',
    helpDragPan: 'Seret (Klik-Tahan / Geser Layar): Geser, putar & miringkan sudut kamera',
    helpScrollZoom: 'Gulir Mouse / Cubit Layar: Perbesar (Zoom In) dan perkecil (Zoom Out)',
    helpClickAgent: 'Klik Karyawan AI mana saja: Lihat layar laptop 3D, log live & chat langsung',
    helpQuadMode: 'Quad 2x2: Pantau 4 kamera CCTV sekaligus; klik kuadran untuk perbesar',
    helpGhostSection: 'Mode Hantu Dewan Pengawas (Gaya GTA)',
    helpGhostWalk: 'W A S D / Tombol Panah (atau D-Pad): Berjalan ke seluruh ruangan menembus sekat',
    helpGhostSprint: 'Tahan Shift: Lari lebih cepat antar departemen',
    helpGhostJump: 'Spasi (atau tombol LONCAT): Melompat · Tekan 2x untuk Double Jump · Tahan untuk loncat-loncat terus',
    helpGhostLook: 'Seret Mouse: Putar kamera third-person mengelilingi avatar Hantu Anda',
    helpGhostExit: 'Klik CAM-01..05 atau Keluar Hantu untuk kembali ke kamera CCTV',
    helpCloseBtn: 'Tutup',
  },
};

const TASK_TITLE_PREFIX_PAIRS: Array<[string, string]> = [
  ['Product Spec & Roadmap:', 'Spesifikasi & Roadmap Produk:'],
  ['System Architecture Blueprint:', 'Blueprint Arsitektur Sistem:'],
  ['UX Flow & Design System:', 'Alur UX & Sistem Desain:'],
  ['Schema & Indexing Migration:', 'Migrasi Skema & Indeks DB:'],
  ['Core API & Service Layer:', 'API Inti & Service Layer:'],
  ['Interactive Dashboard & Client UI:', 'Antarmuka Web & UI Interaktif:'],
  ['Go-To-Market & SEO Campaign:', 'Kampanye Pemasaran & SEO:'],
  ['ROI & Unit Economics Forecast:', 'Proyeksi ROI & Keuangan:'],
  ['Regulatory & Privacy Compliance Audit:', 'Audit Kepatuhan Regulasi & Privasi:'],
];

export function localizeTaskTitle(title: string, language: LanguageCode): string {
  for (const [enPrefix, idPrefix] of TASK_TITLE_PREFIX_PAIRS) {
    if (language === 'id' && title.startsWith(enPrefix)) {
      return idPrefix + title.slice(enPrefix.length);
    }
    if (language === 'en' && title.startsWith(idPrefix)) {
      return enPrefix + title.slice(idPrefix.length);
    }
  }
  return title;
}
