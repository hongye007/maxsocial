import { execFile } from 'node:child_process';
import { access, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const apiUrl = process.env.API_URL ?? 'http://localhost:4000';
const id = Date.now();
const password = 'MaxSocial123!';

async function request(path, options = {}) {
  const response = await fetch(`${apiUrl}${path}`, {
    ...options,
    headers: {
      'content-type': 'application/json',
      ...(options.headers ?? {})
    }
  });

  const text = await response.text();
  const body = text ? JSON.parse(text) : null;

  if (!response.ok) {
    throw new Error(`${path} returned ${response.status}: ${text}`);
  }

  return body;
}

async function runRuntimeCli(configPath, logPath, pidPath, args) {
  const result = await execFileAsync(
    'pnpm',
    ['--filter', '@maxsocial/runtime-cli', 'run', 'runtime', ...args],
    {
      env: {
        ...process.env,
        MAXSOCIAL_RUNTIME_CONFIG: configPath,
        MAXSOCIAL_RUNTIME_LOG: logPath,
        MAXSOCIAL_RUNTIME_PID: pidPath,
        MAXSOCIAL_LAUNCH_AGENTS_DIR: launchAgentsDir,
        MAXSOCIAL_PROVIDER_CONFIG: providerConfigPath,
        DOUBAO_API_KEY: doubaoSecretValue,
        MAXSOCIAL_DOUBAO_REAL_TTS_ENABLED: 'false',
        MAXSOCIAL_HYPERFRAMES_REAL_RENDER_ENABLED: 'false',
        MAXSOCIAL_OPENMONTAGE_REAL_PIPELINE_ENABLED: 'false'
      },
      cwd: process.cwd(),
      timeout: 30_000
    }
  );

  return `${result.stdout}${result.stderr}`;
}

async function runRuntimeCliRaw(configPath, logPath, pidPath, args) {
  try {
    const output = await runRuntimeCli(configPath, logPath, pidPath, args);
    return { exitCode: 0, output };
  } catch (error) {
    return {
      exitCode: typeof error.code === 'number' ? error.code : 1,
      output: `${error.stdout ?? ''}${error.stderr ?? ''}${error.message ?? ''}`
    };
  }
}

async function delay(ms) {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

async function register() {
  return request('/auth/register', {
    method: 'POST',
    body: JSON.stringify({
      name: 'Runtime CLI Smoke',
      email: `runtime-cli-${id}@example.com`,
      password,
      workspaceName: 'Runtime CLI Workspace'
    })
  });
}

const tempDir = await mkdtemp(join(tmpdir(), 'maxsocial-runtime-cli-smoke-'));
const configPath = join(tempDir, 'runtime.json');
const logPath = join(tempDir, 'runtime.log');
const pidPath = join(tempDir, 'runtime.pid');
const launchAgentsDir = join(tempDir, 'LaunchAgents');
const launchAgentPlistPath = join(launchAgentsDir, 'com.maxsocial.runtime.plist');
const providerConfigPath = join(tempDir, 'providers.json');
const doubaoSecretValue = 'secret-smoke-doubao-value';

try {
  const owner = await register();
  const ownerHeaders = { authorization: `Bearer ${owner.token}` };

  const registerOutput = await runRuntimeCli(configPath, logPath, pidPath, [
    'runtime',
    'register',
    '--api-url',
    apiUrl,
    '--user-token',
    owner.token,
    '--workspace-id',
    owner.workspaceId,
    '--name',
    'Smoke Runtime CLI',
    '--capability',
    'mock_media_render',
    '--capability',
    'voiceover',
    '--capability',
    'render',
    '--capability',
    'media_pipeline'
  ]);

  if (!registerOutput.includes('registered runtime')) {
    throw new Error(`runtime CLI registration output was unexpected: ${registerOutput}`);
  }

  console.log('runtime cli registered local runtime');

  const statusOutput = await runRuntimeCli(configPath, logPath, pidPath, ['runtime', 'status']);
  const statusJson = statusOutput.slice(statusOutput.indexOf('{'), statusOutput.lastIndexOf('}') + 1);
  const status = JSON.parse(statusJson);
  if (
    status.providerConfigPath !== providerConfigPath ||
    status.providerConfigExists !== false ||
    status.providerSummaryStatus !== 'not_configured' ||
    !Array.isArray(status.configuredProviderIds) ||
    status.configuredProviderIds.some((providerId) =>
      ['doubao_voice', 'hyperframes', 'openmontage'].includes(providerId)
    ) ||
    statusOutput.includes(owner.token) ||
    statusOutput.includes('mrt_')
  ) {
    throw new Error(`runtime CLI status did not expose safe initial provider summary: ${statusOutput}`);
  }

  console.log('runtime cli status redacted tokens');

  const providerListOutput = await runRuntimeCli(configPath, logPath, pidPath, ['provider', 'list']);
  if (
    !providerListOutput.includes('doubao_voice') ||
    !providerListOutput.includes('openmontage') ||
    providerListOutput.includes(doubaoSecretValue)
  ) {
    throw new Error(`runtime provider list output was unexpected: ${providerListOutput}`);
  }

  console.log('runtime cli provider list exposes local provider registry without secret leakage');

  const providerConfigureOutput = await runRuntimeCli(configPath, logPath, pidPath, [
    'provider',
    'configure',
    '--provider',
    'doubao_voice',
    '--credential-mode',
    'local_env',
    '--credential-env',
    'DOUBAO_API_KEY',
    '--setting',
    'speaker=zh_male_liufei_uranus_bigtts',
    '--setting',
    'format=mp3'
  ]);
  if (
    !providerConfigureOutput.includes('configured local provider doubao_voice') ||
    providerConfigureOutput.includes(doubaoSecretValue)
  ) {
    throw new Error(`runtime provider configure output was unexpected: ${providerConfigureOutput}`);
  }

  const providerConfig = await readFile(providerConfigPath, 'utf8');
  if (!providerConfig.includes('DOUBAO_API_KEY') || providerConfig.includes(doubaoSecretValue)) {
    throw new Error('runtime provider config did not preserve env reference safely');
  }

  console.log('runtime cli provider configure stores env reference without plaintext secret');

  const providerStatusOutput = await runRuntimeCli(configPath, logPath, pidPath, [
    'provider',
    'status',
    '--provider',
    'doubao_voice'
  ]);
  const providerStatusJson = providerStatusOutput.slice(
    providerStatusOutput.indexOf('{'),
    providerStatusOutput.lastIndexOf('}') + 1
  );
  const providerStatus = JSON.parse(providerStatusJson);
  if (
    providerStatus.configured !== true ||
    providerStatus.credentialEnv !== 'DOUBAO_API_KEY' ||
    providerStatus.credentialAvailable !== true ||
    providerStatusOutput.includes(doubaoSecretValue)
  ) {
    throw new Error(`runtime provider status output was unexpected: ${providerStatusOutput}`);
  }

  console.log('runtime cli provider status reports redacted local env readiness');

  const providerTestOutput = await runRuntimeCli(configPath, logPath, pidPath, [
    'provider',
    'test',
    '--provider',
    'doubao_voice'
  ]);
  const providerTestJson = providerTestOutput.slice(
    providerTestOutput.indexOf('{'),
    providerTestOutput.lastIndexOf('}') + 1
  );
  const providerTest = JSON.parse(providerTestJson);
  if (providerTest.ok !== true || providerTestOutput.includes(doubaoSecretValue)) {
    throw new Error(`runtime provider test output was unexpected: ${providerTestOutput}`);
  }

  console.log('runtime cli provider test validates local env reference without secret leakage');

  const hyperframesConfigureOutput = await runRuntimeCli(configPath, logPath, pidPath, [
    'provider',
    'configure',
    '--provider',
    'hyperframes',
    '--credential-mode',
    'none',
    '--setting',
    'outputPath=output/final.mp4'
  ]);
  if (!hyperframesConfigureOutput.includes('configured local provider hyperframes')) {
    throw new Error(`runtime hyperframes provider configure output was unexpected: ${hyperframesConfigureOutput}`);
  }

  const hyperframesTestOutput = await runRuntimeCli(configPath, logPath, pidPath, [
    'provider',
    'test',
    '--provider',
    'hyperframes'
  ]);
  const hyperframesTestJson = hyperframesTestOutput.slice(
    hyperframesTestOutput.indexOf('{'),
    hyperframesTestOutput.lastIndexOf('}') + 1
  );
  const hyperframesTest = JSON.parse(hyperframesTestJson);
  if (hyperframesTest.ok !== true || hyperframesTestOutput.includes(doubaoSecretValue)) {
    throw new Error(`runtime hyperframes provider test output was unexpected: ${hyperframesTestOutput}`);
  }

  console.log('runtime cli hyperframes provider config validates dry-run readiness');

  const openMontageConfigureOutput = await runRuntimeCli(configPath, logPath, pidPath, [
    'provider',
    'configure',
    '--provider',
    'openmontage',
    '--credential-mode',
    'none',
    '--setting',
    'outputDir=output/openmontage'
  ]);
  if (!openMontageConfigureOutput.includes('configured local provider openmontage')) {
    throw new Error(`runtime OpenMontage provider configure output was unexpected: ${openMontageConfigureOutput}`);
  }

  const openMontageTestOutput = await runRuntimeCli(configPath, logPath, pidPath, [
    'provider',
    'test',
    '--provider',
    'openmontage'
  ]);
  const openMontageTestJson = openMontageTestOutput.slice(
    openMontageTestOutput.indexOf('{'),
    openMontageTestOutput.lastIndexOf('}') + 1
  );
  const openMontageTest = JSON.parse(openMontageTestJson);
  if (openMontageTest.ok !== true || openMontageTestOutput.includes(doubaoSecretValue)) {
    throw new Error(`runtime OpenMontage provider test output was unexpected: ${openMontageTestOutput}`);
  }

  console.log('runtime cli OpenMontage provider config validates dry-run readiness');

  const configuredStatusOutput = await runRuntimeCli(configPath, logPath, pidPath, ['runtime', 'status']);
  const configuredStatusJson = configuredStatusOutput.slice(
    configuredStatusOutput.indexOf('{'),
    configuredStatusOutput.lastIndexOf('}') + 1
  );
  const configuredStatus = JSON.parse(configuredStatusJson);
  if (
    configuredStatus.providerConfigPath !== providerConfigPath ||
    configuredStatus.providerConfigExists !== true ||
    configuredStatus.providerSummaryStatus !== 'ready' ||
    configuredStatus.missingCredentialCount !== 0 ||
    !Array.isArray(configuredStatus.configuredProviderIds) ||
    !configuredStatus.configuredProviderIds.includes('doubao_voice') ||
    !configuredStatus.configuredProviderIds.includes('hyperframes') ||
    !configuredStatus.configuredProviderIds.includes('openmontage') ||
    !Array.isArray(configuredStatus.missingCredentialProviderIds) ||
    configuredStatus.missingCredentialProviderIds.length !== 0 ||
    configuredStatusOutput.includes(doubaoSecretValue) ||
    configuredStatusOutput.includes(owner.token) ||
    configuredStatusOutput.includes('mrt_')
  ) {
    throw new Error(`runtime CLI status did not expose safe provider summary: ${configuredStatusOutput}`);
  }

  console.log('runtime cli status reports safe provider pointer summary');

  const doctorOutput = await runRuntimeCli(configPath, logPath, pidPath, ['runtime', 'doctor']);
  const doctorJson = doctorOutput.slice(
    doctorOutput.indexOf('{'),
    doctorOutput.lastIndexOf('}') + 1
  );
  const doctor = JSON.parse(doctorJson);
  const doctorText = JSON.stringify(doctor);
  const doctorDoubao = doctor.providers?.find((provider) => provider.providerId === 'doubao_voice');
  const doctorHyperframes = doctor.providers?.find((provider) => provider.providerId === 'hyperframes');
  const doctorOpenMontage = doctor.providers?.find((provider) => provider.providerId === 'openmontage');
  if (
    doctor.runtime?.configured !== true ||
    doctor.runtime?.hasRuntimeToken !== true ||
    doctor.providerConfigExists !== true ||
    doctor.providerSummary?.providerSummaryStatus !== 'ready' ||
    doctor.providerSummary?.missingCredentialCount !== 0 ||
    !doctor.providerSummary?.configuredProviderIds?.includes('doubao_voice') ||
    !doctor.providerSummary.configuredProviderIds.includes('hyperframes') ||
    !doctor.providerSummary.configuredProviderIds.includes('openmontage') ||
    doctor.providerSummary?.missingCredentialProviderIds?.length !== 0 ||
    doctor.daemon?.running !== false ||
    doctor.api?.reachable !== true ||
    !doctorDoubao?.configured ||
    doctorDoubao.credentialEnv !== 'DOUBAO_API_KEY' ||
    doctorDoubao.credentialAvailable !== true ||
    !doctorDoubao.settingKeys.includes('speaker') ||
    doctorDoubao.settings ||
    !doctorHyperframes?.configured ||
    doctorHyperframes.credentialMode !== 'none' ||
    !doctorOpenMontage?.configured ||
    doctorOpenMontage.credentialMode !== 'none' ||
    !Array.isArray(doctor.nextActions) ||
    doctorText.includes(owner.token) ||
    doctorText.includes('mrt_') ||
    doctorText.includes(doubaoSecretValue) ||
    doctorText.includes('zh_male_liufei_uranus_bigtts') ||
    doctorText.includes('output/final.mp4') ||
    doctorText.includes('output/openmontage')
  ) {
    throw new Error(`runtime doctor output was unexpected: ${doctorOutput}`);
  }

  console.log('runtime cli doctor reports redacted recovery diagnostics');

  const doctorUploadOutput = await runRuntimeCli(configPath, logPath, pidPath, ['runtime', 'doctor', '--upload']);
  if (!doctorUploadOutput.includes('uploaded runtime diagnostics')) {
    throw new Error(`runtime doctor upload output was unexpected: ${doctorUploadOutput}`);
  }

  const runtimesAfterDoctor = await request(`/workspaces/${owner.workspaceId}/agent-runtimes`, {
    headers: ownerHeaders
  });
  const reportedRuntime = runtimesAfterDoctor.find((runtime) => runtime.id === doctor.runtime.runtimeId);
  const diagnosticText = JSON.stringify(reportedRuntime?.diagnosticReport ?? {});
  if (
    !reportedRuntime?.lastDiagnosticAt ||
    reportedRuntime.diagnosticReport?.api?.reachable !== true ||
    reportedRuntime.diagnosticReport?.daemon?.running !== false ||
    reportedRuntime.diagnosticReport?.providerConfigExists !== true ||
    reportedRuntime.diagnosticReport?.providerSummary?.providerSummaryStatus !== 'ready' ||
    reportedRuntime.diagnosticReport?.providerSummary?.missingCredentialCount !== 0 ||
    !reportedRuntime.diagnosticReport?.providers?.some((provider) => provider.providerId === 'doubao_voice') ||
    !reportedRuntime.diagnosticReport?.providers?.some((provider) => provider.providerId === 'openmontage') ||
    diagnosticText.includes(owner.token) ||
    diagnosticText.includes('mrt_') ||
    diagnosticText.includes(doubaoSecretValue) ||
    diagnosticText.includes('zh_male_liufei_uranus_bigtts') ||
    diagnosticText.includes('output/final.mp4') ||
    diagnosticText.includes('output/openmontage')
  ) {
    throw new Error('runtime doctor upload did not persist a safe diagnostic report');
  }

  console.log('runtime cli doctor uploaded safe diagnostics');

  const launchAgentPrintOutput = await runRuntimeCli(configPath, logPath, pidPath, [
    'runtime',
    'launch-agent',
    'print'
  ]);
  if (
    !launchAgentPrintOutput.includes('<key>ProgramArguments</key>') ||
    !launchAgentPrintOutput.includes('<string>runtime</string>') ||
    !launchAgentPrintOutput.includes('<string>start</string>') ||
    launchAgentPrintOutput.includes('--background')
  ) {
    throw new Error(`runtime launch-agent print output was unexpected: ${launchAgentPrintOutput}`);
  }
  if (launchAgentPrintOutput.includes(owner.token) || launchAgentPrintOutput.includes('mrt_')) {
    throw new Error('runtime launch-agent print leaked a token');
  }

  console.log('runtime cli launch agent print generates foreground plist without token leakage');

  const launchAgentInstallOutput = await runRuntimeCli(configPath, logPath, pidPath, [
    'runtime',
    'launch-agent',
    'install'
  ]);
  if (!launchAgentInstallOutput.includes(`installed launch agent plist ${launchAgentPlistPath}`)) {
    throw new Error(`runtime launch-agent install output was unexpected: ${launchAgentInstallOutput}`);
  }

  const launchAgentPlist = await readFile(launchAgentPlistPath, 'utf8');
  if (launchAgentPlist.includes(owner.token) || launchAgentPlist.includes('mrt_')) {
    throw new Error('runtime launch-agent plist leaked a token');
  }

  const launchAgentStatusOutput = await runRuntimeCli(configPath, logPath, pidPath, [
    'runtime',
    'launch-agent',
    'status'
  ]);
  const launchAgentStatusJson = launchAgentStatusOutput.slice(
    launchAgentStatusOutput.indexOf('{'),
    launchAgentStatusOutput.lastIndexOf('}') + 1
  );
  const launchAgentStatus = JSON.parse(launchAgentStatusJson);
  if (launchAgentStatus.installed !== true || launchAgentStatus.plistPath !== launchAgentPlistPath) {
    throw new Error(`runtime launch-agent status should be installed: ${launchAgentStatusOutput}`);
  }

  console.log('runtime cli launch agent status reports installed plist');

  const launchAgentDoctorOutput = await runRuntimeCli(configPath, logPath, pidPath, [
    'runtime',
    'doctor',
    '--upload'
  ]);
  if (!launchAgentDoctorOutput.includes('uploaded runtime diagnostics')) {
    throw new Error(`runtime launch-agent doctor upload output was unexpected: ${launchAgentDoctorOutput}`);
  }

  const runtimesAfterLaunchAgentDoctor = await request(`/workspaces/${owner.workspaceId}/agent-runtimes`, {
    headers: ownerHeaders
  });
  const launchAgentReportedRuntime = runtimesAfterLaunchAgentDoctor.find(
    (runtime) => runtime.id === doctor.runtime.runtimeId
  );
  if (
    launchAgentReportedRuntime?.diagnosticReport?.launchAgent?.installed !== true ||
    launchAgentReportedRuntime.diagnosticReport.launchAgent.plistPath !== launchAgentPlistPath
  ) {
    throw new Error('runtime doctor upload did not persist LaunchAgent installation status');
  }

  console.log('runtime cli doctor uploaded LaunchAgent installation status');

  const launchAgentUninstallOutput = await runRuntimeCli(configPath, logPath, pidPath, [
    'runtime',
    'launch-agent',
    'uninstall'
  ]);
  if (!launchAgentUninstallOutput.includes(`removed launch agent plist ${launchAgentPlistPath}`)) {
    throw new Error(`runtime launch-agent uninstall output was unexpected: ${launchAgentUninstallOutput}`);
  }

  const launchAgentRemovedOutput = await runRuntimeCli(configPath, logPath, pidPath, [
    'runtime',
    'launch-agent',
    'status'
  ]);
  const launchAgentRemovedJson = launchAgentRemovedOutput.slice(
    launchAgentRemovedOutput.indexOf('{'),
    launchAgentRemovedOutput.lastIndexOf('}') + 1
  );
  const launchAgentRemovedStatus = JSON.parse(launchAgentRemovedJson);
  if (launchAgentRemovedStatus.installed !== false) {
    throw new Error(`runtime launch-agent status should be uninstalled: ${launchAgentRemovedOutput}`);
  }

  console.log('runtime cli launch agent uninstall removes plist');

  const channel = await request('/channels', {
    method: 'POST',
    headers: ownerHeaders,
    body: JSON.stringify({
      workspaceId: owner.workspaceId,
      platform: 'telegram',
      accountName: 'Runtime Skill Bundle Telegram',
      connectionMode: 'manual',
      publishingMode: 'manual_package'
    })
  });

  const team = await request(`/workspaces/${owner.workspaceId}/channels/${channel.id}/virtual-team`, {
    method: 'POST',
    headers: ownerHeaders,
    body: JSON.stringify({
      name: 'Runtime Skill Bundle Squad',
      description: 'Tests local runtime skill materialization.',
      styleGuide: 'Keep local execution context explicit.',
      roles: [
        {
          role: 'chief_editor',
          name: 'Chief Editor',
          instructions: 'Own angle, quality, and final review.',
          enabled: true
        }
      ]
    })
  });

  const chiefEditor = team.roles.find((role) => role.role === 'chief_editor');
  if (!chiefEditor?.id) {
    throw new Error('runtime skill smoke did not create chief editor role');
  }

  const skill = await request('/skills', {
    method: 'POST',
    headers: ownerHeaders,
    body: JSON.stringify({
      workspaceId: owner.workspaceId,
      name: 'Runtime Doubao Voice Skill',
      slug: 'runtime-doubao-voice',
      description: 'Guides local voiceover execution.',
      content: '# Runtime Doubao Voice\n\nUse local env credentials and never print provider secrets.',
      tags: ['runtime', 'voiceover']
    })
  });

  await request(`/workspaces/${owner.workspaceId}/virtual-team-roles/${chiefEditor.id}/skills`, {
    method: 'POST',
    headers: ownerHeaders,
    body: JSON.stringify({
      skillIds: [skill.id]
    })
  });

  const skillBoundTask = await request('/agent-tasks', {
    method: 'POST',
    headers: ownerHeaders,
    body: JSON.stringify({
      workspaceId: owner.workspaceId,
      kind: 'mock_media_render',
      virtualTeamRoleId: chiefEditor.id,
      skillIds: [skill.id],
      input: {
        brief: 'Create mock metadata with the chief editor skill bundle.',
        expectedOutput: 'skill-bound-mock-report.json'
      }
    })
  });

  if (skillBoundTask.input?.skillBundle?.skills?.[0]?.content !== skill.content) {
    throw new Error('runtime skill-bound task did not include full skill content');
  }

  console.log('created skill-bound task for runtime cli');

  const task = await request('/agent-tasks', {
    method: 'POST',
    headers: ownerHeaders,
    body: JSON.stringify({
      workspaceId: owner.workspaceId,
      kind: 'mock_media_render',
      input: {
        brief: 'Create mock metadata through the runtime CLI.',
        expectedOutput: 'mock-report.json'
      }
    })
  });

  console.log('created mock task for runtime cli');

  const voiceoverTask = await request('/agent-tasks', {
    method: 'POST',
    headers: ownerHeaders,
    body: JSON.stringify({
      workspaceId: owner.workspaceId,
      kind: 'voiceover',
      input: {
        text: '你好，这是一个语音测试',
        speaker: 'zh_male_liufei_uranus_bigtts',
        format: 'mp3',
        sampleRate: 24000
      }
    })
  });

  console.log('created doubao voiceover task for runtime cli');

  const renderTask = await request('/agent-tasks', {
    method: 'POST',
    headers: ownerHeaders,
    body: JSON.stringify({
      workspaceId: owner.workspaceId,
      kind: 'render',
      input: {
        compositionPath: 'compositions/demo.html',
        outputPath: 'output/demo.mp4'
      }
    })
  });

  console.log('created hyperframes render task for runtime cli');

  const mediaPipelineTask = await request('/agent-tasks', {
    method: 'POST',
    headers: ownerHeaders,
    body: JSON.stringify({
      workspaceId: owner.workspaceId,
      kind: 'media_pipeline',
      input: {
        brief: 'Plan an OpenMontage short-video pipeline from script to final assets.',
        targetPlatform: 'douyin',
        outputDir: 'output/openmontage'
      }
    })
  });

  console.log('created OpenMontage media pipeline task for runtime cli');

  const startOutput = await runRuntimeCli(configPath, logPath, pidPath, [
    'runtime',
    'start',
    '--max-ticks',
    '6',
    '--interval-ms',
    '0',
    '--idle-interval-ms',
    '0'
  ]);
  if (
    !startOutput.includes(`completed runtime task ${skillBoundTask.id}`) ||
    !startOutput.includes(`completed runtime task ${task.id}`) ||
    !startOutput.includes('runtime loop stopped')
  ) {
    throw new Error(`runtime CLI start output was unexpected: ${startOutput}`);
  }

  console.log('runtime cli daemon loop completed claimed task');

  const logsOutput = await runRuntimeCli(configPath, logPath, pidPath, ['runtime', 'logs', '--lines', '20']);
  if (!logsOutput.includes(`completed runtime task ${task.id}`)) {
    throw new Error(`runtime CLI logs did not include completed task: ${logsOutput}`);
  }
  if (logsOutput.includes(owner.token) || logsOutput.includes('mrt_')) {
    throw new Error('runtime CLI logs leaked a token');
  }

  console.log('runtime cli local logs include task without token leakage');

  const daemonStatusOutput = await runRuntimeCli(configPath, logPath, pidPath, [
    'runtime',
    'daemon-status'
  ]);
  const daemonStatusJson = daemonStatusOutput.slice(
    daemonStatusOutput.indexOf('{'),
    daemonStatusOutput.lastIndexOf('}') + 1
  );
  const daemonStatus = JSON.parse(daemonStatusJson);
  if (daemonStatus.running !== false) {
    throw new Error(`runtime daemon status should be stopped: ${daemonStatusOutput}`);
  }

  console.log('runtime cli daemon status reports stopped after bounded loop');

  const stopOutput = await runRuntimeCli(configPath, logPath, pidPath, ['runtime', 'stop']);
  if (!stopOutput.includes('runtime daemon is not running')) {
    throw new Error(`runtime CLI stop output was unexpected: ${stopOutput}`);
  }

  console.log('runtime cli stop handles stopped daemon');

  const backgroundTask = await request('/agent-tasks', {
    method: 'POST',
    headers: ownerHeaders,
    body: JSON.stringify({
      workspaceId: owner.workspaceId,
      kind: 'mock_media_render',
      input: {
        brief: 'Create mock metadata through the background runtime CLI.',
        expectedOutput: 'background-mock-report.json'
      }
    })
  });

  console.log('created mock task for background runtime cli');

  const backgroundStartOutput = await runRuntimeCli(configPath, logPath, pidPath, [
    'runtime',
    'start',
    '--background',
    '--max-ticks',
    '100',
    '--interval-ms',
    '100',
    '--idle-interval-ms',
    '100'
  ]);
  if (!backgroundStartOutput.includes('runtime daemon started pid=')) {
    throw new Error(`runtime background start output was unexpected: ${backgroundStartOutput}`);
  }

  console.log('runtime cli background daemon started');

  const runningStatusOutput = await runRuntimeCli(configPath, logPath, pidPath, [
    'runtime',
    'daemon-status'
  ]);
  const runningStatusJson = runningStatusOutput.slice(
    runningStatusOutput.indexOf('{'),
    runningStatusOutput.lastIndexOf('}') + 1
  );
  const runningStatus = JSON.parse(runningStatusJson);
  if (runningStatus.running !== true || typeof runningStatus.pid !== 'number') {
    throw new Error(`runtime daemon status should be running: ${runningStatusOutput}`);
  }

  console.log('runtime cli daemon status reports running background daemon');

  await delay(500);

  const backgroundStopOutput = await runRuntimeCli(configPath, logPath, pidPath, ['runtime', 'stop']);
  if (!backgroundStopOutput.includes('stopped runtime daemon')) {
    throw new Error(`runtime background stop output was unexpected: ${backgroundStopOutput}`);
  }

  console.log('runtime cli stopped background daemon');

  const tasks = await request(`/workspaces/${owner.workspaceId}/agent-tasks`, {
    headers: ownerHeaders
  });

  const completed = tasks.find((item) => item.id === task.id);
  if (
    completed?.status !== 'completed' ||
    completed.artifacts.length !== 1 ||
    completed.artifacts[0]?.access?.mode !== 'runtime_local_file' ||
    !(await fileExists(completed.artifacts[0]?.access?.localPath))
  ) {
    throw new Error('runtime CLI task did not complete with artifact metadata');
  }

  const skillBoundCompleted = tasks.find((item) => item.id === skillBoundTask.id);
  const skillBoundLocalPath = skillBoundCompleted?.artifacts[0]?.access?.localPath;
  if (
    skillBoundCompleted?.status !== 'completed' ||
    skillBoundCompleted.artifacts[0]?.metadata?.skillCount !== 1 ||
    !skillBoundLocalPath ||
    !(await fileExists(join(dirname(skillBoundLocalPath), 'input', 'task.json'))) ||
    !(await fileExists(join(dirname(skillBoundLocalPath), 'input', 'virtual-employee.json'))) ||
    !(await fileExists(join(dirname(skillBoundLocalPath), 'input', 'skill-bundle.json'))) ||
    !(await fileExists(join(dirname(skillBoundLocalPath), 'input', 'skills', 'runtime-doubao-voice.md')))
  ) {
    throw new Error('runtime CLI did not materialize skill-bound task workspace files');
  }

  const localSkillMarkdown = await readFile(
    join(dirname(skillBoundLocalPath), 'input', 'skills', 'runtime-doubao-voice.md'),
    'utf8'
  );
  if (!localSkillMarkdown.includes('never print provider secrets') || localSkillMarkdown.includes(doubaoSecretValue)) {
    throw new Error('runtime CLI skill workspace content was unsafe or incomplete');
  }

  console.log('runtime cli materialized local task workspace with virtual employee and skill files');

  const voiceoverCompleted = tasks.find((item) => item.id === voiceoverTask.id);
  if (
    voiceoverCompleted?.status !== 'completed' ||
    voiceoverCompleted.artifacts[0]?.metadata?.provider !== 'doubao_voice' ||
    voiceoverCompleted.artifacts[0]?.metadata?.speaker !== 'zh_male_liufei_uranus_bigtts' ||
    voiceoverCompleted.artifacts[0]?.access?.mode !== 'runtime_local_file' ||
    !(await fileExists(voiceoverCompleted.artifacts[0]?.access?.localPath)) ||
    JSON.stringify(voiceoverCompleted).includes(doubaoSecretValue)
  ) {
    throw new Error('runtime CLI voiceover task did not complete through Doubao adapter safely');
  }

  const renderCompleted = tasks.find((item) => item.id === renderTask.id);
  if (
    renderCompleted?.status !== 'completed' ||
    renderCompleted.artifacts[0]?.metadata?.provider !== 'hyperframes' ||
    renderCompleted.artifacts[0]?.metadata?.dryRun !== true ||
    renderCompleted.artifacts[0]?.access?.mode !== 'runtime_local_file' ||
    !(await fileExists(renderCompleted.artifacts[0]?.access?.localPath))
  ) {
    throw new Error('runtime CLI render task did not complete through HyperFrames adapter safely');
  }

  const mediaPipelineCompleted = tasks.find((item) => item.id === mediaPipelineTask.id);
  if (
    mediaPipelineCompleted?.status !== 'completed' ||
    mediaPipelineCompleted.artifacts[0]?.metadata?.provider !== 'openmontage' ||
    mediaPipelineCompleted.artifacts[0]?.metadata?.dryRun !== true ||
    mediaPipelineCompleted.artifacts[0]?.kind !== 'report' ||
    mediaPipelineCompleted.artifacts[0]?.access?.mode !== 'runtime_local_file' ||
    !(await fileExists(mediaPipelineCompleted.artifacts[0]?.access?.localPath)) ||
    JSON.stringify(mediaPipelineCompleted).includes(doubaoSecretValue)
  ) {
    throw new Error('runtime CLI media pipeline task did not complete through OpenMontage adapter safely');
  }

  const backgroundCompleted = tasks.find((item) => item.id === backgroundTask.id);
  if (
    backgroundCompleted?.status !== 'completed' ||
    backgroundCompleted.artifacts.length !== 1 ||
    backgroundCompleted.artifacts[0]?.access?.mode !== 'runtime_local_file' ||
    !(await fileExists(backgroundCompleted.artifacts[0]?.access?.localPath))
  ) {
    throw new Error('background runtime CLI task did not complete with artifact metadata');
  }

  const readiness = await request(`/workspaces/${owner.workspaceId}/local-runtime-readiness`, {
    headers: ownerHeaders
  });
  const readinessText = JSON.stringify(readiness);
  const doubaoCoverage = readiness.providerCoverage?.find((provider) => provider.providerId === 'doubao_voice');
  const hyperframesCoverage = readiness.providerCoverage?.find((provider) => provider.providerId === 'hyperframes');
  const openMontageCoverage = readiness.providerCoverage?.find((provider) => provider.providerId === 'openmontage');
  if (
    !doubaoCoverage?.configured ||
    doubaoCoverage.credentialEnv !== 'DOUBAO_API_KEY' ||
    doubaoCoverage.credentialAvailable !== true ||
    !doubaoCoverage.settingKeys.includes('speaker') ||
    !hyperframesCoverage?.configured ||
    hyperframesCoverage.credentialMode !== 'none' ||
    !hyperframesCoverage.settingKeys.includes('outputPath') ||
    !openMontageCoverage?.configured ||
    openMontageCoverage.credentialMode !== 'none' ||
    !openMontageCoverage.settingKeys.includes('outputDir') ||
    readinessText.includes(doubaoSecretValue)
  ) {
    throw new Error('runtime CLI readiness did not expose safe provider pointer coverage');
  }

  if (
    readiness.summary.lastClaimedTaskId !== backgroundTask.id ||
    readiness.summary.lastClaimedTaskStatus !== 'completed' ||
    typeof readiness.summary.lastClaimedAt !== 'string' ||
    readiness.summary.lastTerminalTaskId !== backgroundTask.id ||
    readiness.summary.lastTerminalTaskStatus !== 'completed' ||
    typeof readiness.summary.lastTerminalAt !== 'string' ||
    readiness.runtimeHealthEvidence?.provider !== 'local_runtime_health_evidence' ||
    readiness.runtimeHealthEvidence.status !== 'ready' ||
    readiness.runtimeHealthEvidence.runtimeCount < 1 ||
    readiness.runtimeHealthEvidence.onlineRuntimeCount < 1 ||
    readiness.runtimeHealthEvidence.freshRuntimeCount < 1 ||
    readiness.runtimeHealthEvidence.staleAfterSeconds !== 120 ||
    readiness.runtimeHealthEvidence.latestHeartbeatFresh !== true ||
    typeof readiness.runtimeHealthEvidence.latestHeartbeatAt !== 'string' ||
    typeof readiness.runtimeHealthEvidence.latestHeartbeatAgeSeconds !== 'number' ||
    readiness.runtimeHealthEvidence.latestHeartbeatAgeSeconds >= 120 ||
    readiness.runtimeHealthEvidence.safeToShare !== true ||
    readiness.recoveryEvidence?.provider !== 'local_runtime_recovery_evidence' ||
    readiness.recoveryEvidence.status !== 'no_action_required' ||
    typeof readiness.recoveryEvidence.primaryAction !== 'string' ||
    readiness.recoveryEvidence.primaryAction.length === 0 ||
    readiness.recoveryEvidence.nextStepId !== null ||
    readiness.recoveryEvidence.doctorUploaded !== true ||
    readiness.recoveryEvidence.daemonRunning !== false ||
    readiness.recoveryEvidence.launchAgentInstalled !== true ||
    readiness.recoveryEvidence.healthStatus !== 'ready' ||
    readiness.recoveryEvidence.safeToShare !== true ||
    readiness.supportSummary?.safeToShare !== true ||
    readiness.supportSummary?.overallStatus !== 'ready' ||
    readiness.supportSummary?.runbookProgress !== '5/5' ||
    readiness.supportSummary?.recentActivity !== true ||
    readiness.supportSummary?.providerValidationPassedCount < 3 ||
    readiness.supportSummary?.containsSecrets !== false ||
    readiness.supportBundle?.provider !== 'local_runtime_support_bundle' ||
    readiness.supportBundle?.bundleSchemaVersion !== 1 ||
    readiness.supportBundle?.safeToShare !== true ||
    readiness.supportBundle?.supportTicket?.status !== 'closed' ||
    readiness.supportBundle.supportTicket.severity !== 'ready' ||
    readiness.supportBundle.supportTicket.issueCode !== 'runtime_ready' ||
    !readiness.supportBundle.supportTicket.recommendedAction.includes('No support action required') ||
    !readiness.supportBundle?.handoffChecklist?.every((item) => item.status === 'passed') ||
    !readiness.supportBundle.handoffChecklist.some((item) => item.id === 'required_runbook_complete') ||
    !readiness.supportBundle.handoffChecklist.some((item) => item.id === 'provider_validation_passed') ||
    !readiness.supportBundle.handoffChecklist.some((item) => item.id === 'redaction_checks_passed') ||
    !readiness.supportBundle.handoffChecklist.some((item) => item.id === 'recent_activity_seen') ||
    !readiness.supportBundle.handoffChecklist.some((item) => item.id === 'support_ticket_closed') ||
    readiness.supportBundle?.summary?.overallStatus !== 'ready' ||
    readiness.supportBundle?.runbook?.progress !== '5/5' ||
    readiness.supportBundle?.runbook?.nextStepId !== null ||
    readiness.supportBundle?.activity?.recentActivity !== true ||
    readiness.supportBundle?.runtimeHealthEvidence?.status !== 'ready' ||
    readiness.supportBundle.runtimeHealthEvidence.latestHeartbeatFresh !== true ||
    readiness.supportBundle.runtimeHealthEvidence.latestHeartbeatAt !==
      readiness.runtimeHealthEvidence.latestHeartbeatAt ||
    readiness.supportBundle?.recoveryEvidence?.status !== 'no_action_required' ||
    readiness.supportBundle.recoveryEvidence.primaryAction !== readiness.recoveryEvidence.primaryAction ||
    !readiness.supportBundle?.redactionChecks?.every((check) => check.status === 'passed') ||
    !readiness.supportBundle.redactionChecks.some((check) => check.id === 'no_runtime_tokens') ||
    !readiness.supportBundle.redactionChecks.some((check) => check.id === 'no_provider_secret_values') ||
    !readiness.supportBundle.redactionChecks.some((check) => check.id === 'no_task_inputs_or_results') ||
    !readiness.supportBundle.redactionChecks.some((check) => check.id === 'no_artifact_local_paths') ||
    !readiness.supportBundle?.providers?.some((provider) => provider.providerId === 'doubao_voice' && provider.validationPassed) ||
    !readiness.supportBundle.providers.some((provider) => provider.providerId === 'hyperframes' && provider.validationPassed) ||
    !readiness.supportBundle.providers.some((provider) => provider.providerId === 'openmontage' && provider.validationPassed) ||
    JSON.stringify(readiness.supportBundle).includes(doubaoSecretValue)
  ) {
    throw new Error('runtime CLI readiness did not expose recent task activity evidence');
  }

  const runtimeReadinessOutput = await runRuntimeCli(configPath, logPath, pidPath, ['runtime', 'readiness']);
  const runtimeReadinessJson = runtimeReadinessOutput.slice(
    runtimeReadinessOutput.indexOf('{'),
    runtimeReadinessOutput.lastIndexOf('}') + 1
  );
  const runtimeReadiness = JSON.parse(runtimeReadinessJson);
  const runtimeReadinessText = JSON.stringify(runtimeReadiness);
  const runtimeReadinessDoubao = runtimeReadiness.providerCoverage?.find(
    (provider) => provider.providerId === 'doubao_voice'
  );
  if (
    runtimeReadiness.provider !== 'local_runtime_cli_readiness' ||
    runtimeReadiness.runtimeId !== doctor.runtime.runtimeId ||
    runtimeReadiness.workspaceId !== owner.workspaceId ||
    runtimeReadiness.status !== readiness.status ||
    runtimeReadiness.summary?.lastTerminalTaskId !== readiness.summary.lastTerminalTaskId ||
    runtimeReadiness.runtimeHealthEvidence?.status !== 'ready' ||
    runtimeReadiness.recoveryEvidence?.status !== 'no_action_required' ||
    runtimeReadiness.supportSummary?.overallStatus !== 'ready' ||
    runtimeReadinessDoubao?.configured !== true ||
    runtimeReadinessDoubao.credentialEnv !== 'DOUBAO_API_KEY' ||
    runtimeReadinessDoubao.credentialAvailable !== true ||
    runtimeReadiness.supportBundle !== undefined ||
    runtimeReadiness.exportPolicy !== undefined ||
    runtimeReadinessText.includes(owner.token) ||
    runtimeReadinessText.includes('mrt_') ||
    runtimeReadinessText.includes(doubaoSecretValue) ||
    runtimeReadinessText.includes(skill.content)
  ) {
    throw new Error(`runtime CLI readiness command did not expose safe server readiness: ${runtimeReadinessOutput}`);
  }

  const runtimeReadinessAuditEvents = await request(`/workspaces/${owner.workspaceId}/audit-events`, {
    headers: ownerHeaders
  });
  if (
    runtimeReadinessAuditEvents.some((event) => event.action === 'agent_runtime.support_bundle_exported') ||
    runtimeReadinessAuditEvents.some((event) => event.action === 'agent_runtime.support_bundle_export_rate_limited') ||
    JSON.stringify(runtimeReadinessAuditEvents).includes(doubaoSecretValue) ||
    JSON.stringify(runtimeReadinessAuditEvents).includes('mrt_')
  ) {
    throw new Error('runtime CLI readiness command created support bundle export side effects');
  }

  console.log('runtime cli readiness command exposes safe server readiness');

  const runtimeReadinessSummaryOutput = await runRuntimeCli(configPath, logPath, pidPath, [
    'runtime',
    'readiness',
    '--summary'
  ]);
  if (
    !runtimeReadinessSummaryOutput.includes('Local runtime readiness: ready') ||
    !runtimeReadinessSummaryOutput.includes('Runtime health: ready') ||
    !runtimeReadinessSummaryOutput.includes('Support summary: ready') ||
    !runtimeReadinessSummaryOutput.includes('doubao_voice=ready') ||
    !runtimeReadinessSummaryOutput.includes('hyperframes=ready') ||
    !runtimeReadinessSummaryOutput.includes('openmontage=ready') ||
    !runtimeReadinessSummaryOutput.includes(`Last terminal task: ${backgroundTask.id} completed`) ||
    runtimeReadinessSummaryOutput.includes('{') ||
    runtimeReadinessSummaryOutput.includes(owner.token) ||
    runtimeReadinessSummaryOutput.includes('mrt_') ||
    runtimeReadinessSummaryOutput.includes(doubaoSecretValue) ||
    runtimeReadinessSummaryOutput.includes(skill.content)
  ) {
    throw new Error(`runtime CLI readiness summary was unsafe or unexpected: ${runtimeReadinessSummaryOutput}`);
  }

  console.log('runtime cli readiness summary is demo friendly');

  const runbookSteps = new Map(readiness.runbook?.steps?.map((step) => [step.id, step]) ?? []);
  const expectedDoneSteps = [
    'register_runtime',
    'configure_doubao_voice',
    'configure_hyperframes',
    'configure_openmontage',
    'run_doctor',
    'upload_doctor'
  ];
  const providerDrafts = new Map(readiness.runbook?.providerConfigDrafts?.map((draft) => [draft.providerId, draft]) ?? []);
  const doubaoDraft = providerDrafts.get('doubao_voice');
  const hyperframesDraft = providerDrafts.get('hyperframes');
  const openMontageDraft = providerDrafts.get('openmontage');
  if (
    readiness.runbook?.provider !== 'local_runtime_handoff_runbook' ||
    readiness.runbook?.secretPolicy !== 'placeholder_only' ||
    readiness.runbook?.summary?.requiredStepCount !== 5 ||
    readiness.runbook.summary.doneRequiredStepCount !== 5 ||
    readiness.runbook.summary.nextStepId !== null ||
    expectedDoneSteps.some((stepId) => runbookSteps.get(stepId)?.status !== 'done') ||
    runbookSteps.get('start_background_runtime')?.status !== 'done' ||
    doubaoDraft?.status !== 'done' ||
    doubaoDraft.credentialPolicy !== 'local_env_reference_only' ||
    doubaoDraft.credentialEnv !== 'DOUBAO_API_KEY' ||
    doubaoDraft.storage?.localPath !== '~/.maxsocial/providers.json' ||
    doubaoDraft.storage?.serverPersistence !== 'status_and_env_reference_only' ||
    doubaoDraft.storage?.secretStorage !== 'user_local_environment' ||
    doubaoDraft.configPreview?.version !== 1 ||
    doubaoDraft.configPreview?.providers?.doubao_voice?.credentialEnv !== 'DOUBAO_API_KEY' ||
    doubaoDraft.configPreview?.providers?.doubao_voice?.settings?.speaker !== 'zh_male_liufei_uranus_bigtts' ||
    !doubaoDraft.validationChecks?.some((check) => check.id === 'env_reference_only' && check.status === 'passed') ||
    !doubaoDraft.validationChecks?.some((check) => check.id === 'no_plaintext_secret' && check.status === 'passed') ||
    !doubaoDraft.validationChecks?.some((check) => check.id === 'cli_schema_preview' && check.status === 'passed') ||
    doubaoDraft.settingDefaults?.speaker !== 'zh_male_liufei_uranus_bigtts' ||
    hyperframesDraft?.status !== 'done' ||
    hyperframesDraft.credentialMode !== 'none' ||
    hyperframesDraft.storage?.secretStorage !== 'no_secret_required' ||
    hyperframesDraft.configPreview?.providers?.hyperframes?.credentialMode !== 'none' ||
    !hyperframesDraft.validationChecks?.some((check) => check.id === 'credential_not_required' && check.status === 'passed') ||
    openMontageDraft?.status !== 'done' ||
    openMontageDraft.storage?.localPath !== '~/.maxsocial/providers.json' ||
    openMontageDraft.configPreview?.providers?.openmontage?.settings?.outputDir !== 'output/openmontage' ||
    !openMontageDraft.validationChecks?.some((check) => check.id === 'cli_schema_preview' && check.status === 'passed') ||
    openMontageDraft.settingDefaults?.outputDir !== 'output/openmontage' ||
    readinessText.includes(doubaoSecretValue)
  ) {
    throw new Error('runtime CLI readiness runbook did not expose step status evidence safely');
  }

  const supportBundleOutput = await runRuntimeCli(configPath, logPath, pidPath, ['runtime', 'support-bundle']);
  const supportBundleJson = supportBundleOutput.slice(
    supportBundleOutput.indexOf('{'),
    supportBundleOutput.lastIndexOf('}') + 1
  );
  const supportBundle = JSON.parse(supportBundleJson);
  const supportBundleText = JSON.stringify(supportBundle);
  const supportBundleProviders = new Map(
    supportBundle.providers?.map((provider) => [provider.providerId, provider]) ?? []
  );
  const supportBundleConfigurationChangeActions =
    supportBundle.configurationEvidence?.recentChanges?.map((change) => change.action) ?? [];
  if (
    supportBundle.provider !== 'local_runtime_support_bundle' ||
    supportBundle.supportTicket?.status !== 'closed' ||
    supportBundle.exportEvidence?.action !== 'agent_runtime.support_bundle_exported' ||
    supportBundle.exportEvidence?.exportSource !== 'runtime_cli' ||
    supportBundle.exportEvidence?.entityType !== 'AgentRuntime' ||
    supportBundle.exportEvidence?.entityId !== doctor.runtime.runtimeId ||
    typeof supportBundle.exportEvidence?.auditEventId !== 'string' ||
    typeof supportBundle.exportEvidence?.exportedAt !== 'string' ||
    !Array.isArray(supportBundle.exportEvidence?.notificationIds) ||
    supportBundle.exportEvidence.notificationIds.length < 1 ||
    supportBundle.exportEvidence?.notificationCount !== supportBundle.exportEvidence.notificationIds.length ||
    !Array.isArray(supportBundle.exportEvidence?.deliveryJobIds) ||
    supportBundle.exportEvidence.deliveryJobIds.length < 1 ||
    supportBundle.exportEvidence?.deliveryJobCount !== supportBundle.exportEvidence.deliveryJobIds.length ||
    supportBundleProviders.get('doubao_voice')?.status !== 'done' ||
    supportBundleProviders.get('doubao_voice')?.detail !== 'provider_configured' ||
    supportBundleProviders.get('hyperframes')?.detail !== 'provider_configured' ||
    supportBundleProviders.get('openmontage')?.detail !== 'provider_configured' ||
    supportBundle.configurationEvidence?.status !== 'configured' ||
    supportBundle.configurationEvidence.virtualTeamCount !== 1 ||
    supportBundle.configurationEvidence.virtualEmployeeCount !== 1 ||
    supportBundle.configurationEvidence.skillCount < 1 ||
    supportBundle.configurationEvidence.roleSkillBindingCount !== 1 ||
    supportBundle.configurationEvidence.containsSkillContent !== false ||
    !supportBundleConfigurationChangeActions.includes('skill.created') ||
    !supportBundleConfigurationChangeActions.includes('virtual_team_role.skills_updated') ||
    !supportBundle.handoffChecklist?.every((item) => item.status === 'passed') ||
    !supportBundle.redactionChecks?.every((check) => check.status === 'passed') ||
    supportBundleText.includes(owner.token) ||
    supportBundleText.includes('mrt_') ||
    supportBundleText.includes(skill.content) ||
    supportBundleText.includes(doubaoSecretValue)
  ) {
    throw new Error(`runtime CLI support bundle output was unsafe or unexpected: ${supportBundleOutput}`);
  }

  const duplicateSupportBundleOutput = await runRuntimeCliRaw(configPath, logPath, pidPath, [
    'runtime',
    'support-bundle'
  ]);
  if (
    duplicateSupportBundleOutput.exitCode === 0 ||
    !duplicateSupportBundleOutput.output.includes('Support bundle export is cooling down') ||
    !duplicateSupportBundleOutput.output.includes('retry after') ||
    duplicateSupportBundleOutput.output.includes(owner.token) ||
    duplicateSupportBundleOutput.output.includes('mrt_') ||
    duplicateSupportBundleOutput.output.includes(doubaoSecretValue) ||
    duplicateSupportBundleOutput.output.includes(skill.content)
  ) {
    throw new Error(`duplicate runtime CLI support bundle export was not safely rate limited: ${duplicateSupportBundleOutput.output}`);
  }

  const supportBundleAuditEvents = await request(`/workspaces/${owner.workspaceId}/audit-events`, {
    headers: ownerHeaders
  });
  if (
    JSON.stringify(supportBundleAuditEvents).includes(owner.token) ||
    JSON.stringify(supportBundleAuditEvents).includes('mrt_') ||
    JSON.stringify(supportBundleAuditEvents).includes(doubaoSecretValue) ||
    !supportBundleAuditEvents.some(
      (event) =>
        event.action === 'agent_runtime.support_bundle_exported' &&
        event.id === supportBundle.exportEvidence.auditEventId &&
        event.entityId === doctor.runtime.runtimeId &&
        event.metadata?.supportTicketStatus === 'closed' &&
        event.metadata?.exportSource === supportBundle.exportEvidence.exportSource &&
        event.metadata?.handoffChecklistPassedCount === 5 &&
        event.metadata?.notificationCount === supportBundle.exportEvidence.notificationCount &&
        event.metadata?.deliveryJobCount === supportBundle.exportEvidence.deliveryJobCount &&
        Array.isArray(event.metadata?.notificationIds) &&
        supportBundle.exportEvidence.notificationIds.every((id) => event.metadata.notificationIds.includes(id)) &&
        Array.isArray(event.metadata?.deliveryJobIds) &&
        supportBundle.exportEvidence.deliveryJobIds.every((id) => event.metadata.deliveryJobIds.includes(id))
    ) ||
    !supportBundleAuditEvents.some(
      (event) =>
        event.action === 'agent_runtime.support_bundle_export_rate_limited' &&
        event.entityType === 'AgentRuntime' &&
        event.entityId === doctor.runtime.runtimeId &&
        event.metadata?.exportSource === 'runtime_cli' &&
        event.metadata?.reason === 'cooldown_active' &&
        event.metadata?.requestedAction === 'agent_runtime.support_bundle_exported' &&
        typeof event.metadata?.retryAfterSeconds === 'number'
    )
  ) {
    throw new Error('runtime CLI support bundle export was not audited safely');
  }

  const readinessAfterDuplicateSupportExport = await request(`/workspaces/${owner.workspaceId}/local-runtime-readiness`, {
    headers: ownerHeaders
  });
  if (
    readinessAfterDuplicateSupportExport.supportBundle?.lastRateLimitedExportEvidence?.action !==
      'agent_runtime.support_bundle_export_rate_limited' ||
    readinessAfterDuplicateSupportExport.supportBundle.lastRateLimitedExportEvidence.exportSource !== 'runtime_cli' ||
    readinessAfterDuplicateSupportExport.supportBundle.lastRateLimitedExportEvidence.entityType !== 'AgentRuntime' ||
    readinessAfterDuplicateSupportExport.supportBundle.lastRateLimitedExportEvidence.entityId !==
      doctor.runtime.runtimeId ||
    readinessAfterDuplicateSupportExport.supportBundle.lastRateLimitedExportEvidence.reason !== 'cooldown_active' ||
    typeof readinessAfterDuplicateSupportExport.supportBundle.lastRateLimitedExportEvidence.retryAfterSeconds !==
      'number' ||
    JSON.stringify(readinessAfterDuplicateSupportExport.supportBundle.lastRateLimitedExportEvidence).includes(
      owner.token
    ) ||
    JSON.stringify(readinessAfterDuplicateSupportExport.supportBundle.lastRateLimitedExportEvidence).includes('mrt_') ||
    JSON.stringify(readinessAfterDuplicateSupportExport.supportBundle.lastRateLimitedExportEvidence).includes(
      doubaoSecretValue
    ) ||
    JSON.stringify(readinessAfterDuplicateSupportExport.supportBundle.lastRateLimitedExportEvidence).includes(
      skill.content
    )
  ) {
    throw new Error('runtime CLI readiness did not expose safe rate-limit evidence');
  }

  const supportBundleNotifications = await request(`/workspaces/${owner.workspaceId}/notifications`, {
    headers: ownerHeaders
  });
  if (
    JSON.stringify(supportBundleNotifications).includes(owner.token) ||
    JSON.stringify(supportBundleNotifications).includes('mrt_') ||
    JSON.stringify(supportBundleNotifications).includes(doubaoSecretValue) ||
    !supportBundleNotifications.some(
      (notification) =>
        notification.type === 'agent_runtime.support_bundle_exported' &&
        notification.entityType === 'AgentRuntime' &&
        notification.entityId === doctor.runtime.runtimeId &&
        notification.status === 'unread' &&
        notification.metadata?.auditEventId === supportBundle.exportEvidence.auditEventId &&
        supportBundle.exportEvidence.notificationIds.includes(notification.id)
    )
  ) {
    throw new Error('runtime CLI support bundle export did not create a safe operator notification');
  }

  const supportBundleDeliveryJobs = await request(`/workspaces/${owner.workspaceId}/notification-deliveries`, {
    headers: ownerHeaders
  });
  if (
    JSON.stringify(supportBundleDeliveryJobs).includes(owner.token) ||
    JSON.stringify(supportBundleDeliveryJobs).includes('mrt_') ||
    JSON.stringify(supportBundleDeliveryJobs).includes(doubaoSecretValue) ||
    !supportBundleDeliveryJobs.some(
      (delivery) =>
        delivery.eventType === 'agent_runtime.support_bundle_exported' &&
        delivery.notificationId &&
        supportBundle.exportEvidence.notificationIds.includes(delivery.notificationId) &&
        supportBundle.exportEvidence.deliveryJobIds.includes(delivery.id)
    )
  ) {
    throw new Error('runtime CLI support bundle export did not create safe delivery queue evidence');
  }

  console.log('runtime cli readiness exposes safe provider pointer coverage');
  console.log('runtime cli readiness exposes recent task activity evidence');
  console.log('runtime cli readiness runbook exposes step status evidence');
  console.log('runtime cli exports safe support bundle');
  console.log('runtime cli support bundle export creates safe audit event');
  console.log('runtime cli support bundle export creates operator notification');
  console.log('workspace task list includes runtime cli completion');
  console.log('\nRuntime CLI smoke passed.');
} finally {
  await rm(tempDir, { recursive: true, force: true });
}

async function fileExists(path) {
  if (typeof path !== 'string' || !path.startsWith(tempDir)) {
    return false;
  }

  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}
