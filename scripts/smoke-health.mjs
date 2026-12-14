const webUrl = process.env.WEB_URL ?? 'http://localhost:3000';
const apiUrl = process.env.API_URL ?? 'http://localhost:4000';
const requestTimeoutMs = 25_000;

async function fetchWithRetry(url) {
  let latestError;

  for (let attempt = 1; attempt <= 5; attempt += 1) {
    try {
      return await fetch(url, { signal: AbortSignal.timeout(requestTimeoutMs) });
    } catch (error) {
      latestError = error;
      if (attempt < 5) {
        await new Promise((resolve) => setTimeout(resolve, attempt * 750));
      }
    }
  }

  throw latestError;
}

async function checkJson(url, expectedStatus = 200) {
  const response = await fetchWithRetry(url);
  if (response.status !== expectedStatus) {
    throw new Error(`${url} returned ${response.status}`);
  }
  return response.json();
}

async function checkText(url, expectedStatus = 200) {
  const response = await fetchWithRetry(url);
  if (response.status !== expectedStatus) {
    throw new Error(`${url} returned ${response.status}`);
  }
  return response.text();
}

const apiHealth = await checkJson(`${apiUrl}/health`);
console.log(`api health: ${apiHealth.status}`);

const dbHealth = await checkJson(`${apiUrl}/health/db`);
console.log(`db health: ${dbHealth.status}`);

const webHtml = await checkText(webUrl);
if (!webHtml.includes('MaxSocial')) {
  throw new Error('web app did not render expected MaxSocial marker');
}
console.log('web health: Creator Home entry rendered');

const dashboardResponse = await fetchWithRetry(`${webUrl}/dashboard`);
const dashboardHtml = await dashboardResponse.text();
if (dashboardResponse.status !== 200 || new URL(dashboardResponse.url).pathname !== '/home' || !dashboardHtml.includes('href="/projects"') || (!dashboardHtml.includes('主导航') && !dashboardHtml.includes('Main navigation'))) {
  throw new Error('Legacy dashboard URL must resolve to Creator Home with project navigation.');
}
console.log('web health: dashboard redirects to Creator Home');

console.log('\nM1 live health smoke passed.');
