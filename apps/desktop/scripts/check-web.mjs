const webUrl = process.env.MAXSOCIAL_DESKTOP_WEB_URL ?? 'http://localhost:3000';

try {
  const response = await fetch(webUrl, { redirect: 'manual', signal: AbortSignal.timeout(2500) });
  if (response.status >= 500) {
    throw new Error(`HTTP ${response.status}`);
  }
  console.log(`MaxSocial Web is available: ${webUrl}`);
} catch (error) {
  console.error(`MaxSocial Web is not available at ${webUrl}.`);
  console.error('Start the existing Web service first or set MAXSOCIAL_DESKTOP_WEB_URL to another deployment.');
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
}
