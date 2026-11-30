// Fail-closed gate for the local demo login. Every condition must hold; any other setting refuses to start.
export function demoRefusals(env: Record<string, string | undefined>): string[] {
  const refusals: string[] = [];
  if (env.MYPRAYER_DEMO_MODE !== 'local') refusals.push('MYPRAYER_DEMO_MODE must be exactly "local"');
  if (env.MYPRAYER_ENVIRONMENT !== 'development') refusals.push('MYPRAYER_ENVIRONMENT must be "development"');
  if (env.NODE_ENV === 'production') refusals.push('NODE_ENV must not be "production"');
  for (const name of ['MONGODB_URI', 'MONGODB_DB', 'PHOTO_PROVIDER_ORIGIN', 'PHOTO_PROVIDER_TOKEN', 'PHOTO_REFERENCE_DIR', 'STAFF_CREDENTIAL_HMAC_KEY']) {
    if (env[name]) refusals.push(name + ' is set; demo mode uses only in-memory synthetic data');
  }
  for (const name of ['K_SERVICE', 'GOOGLE_CLOUD_PROJECT', 'GCLOUD_PROJECT', 'GCE_METADATA_HOST', 'KUBERNETES_SERVICE_HOST', 'AWS_EXECUTION_ENV']) {
    if (env[name]) refusals.push(name + ' indicates a cloud deployment');
  }
  if (env.PORTAL_ORIGIN && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(env.PORTAL_ORIGIN)) refusals.push('PORTAL_ORIGIN must be a localhost origin');
  return refusals;
}
