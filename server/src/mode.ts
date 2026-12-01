// Identity & Access startup guard: development shortcuts and demo mode can never be combined with a non-development environment.
export function startupRefusals(env: Record<string, string | undefined>): string[] {
  const mode = env.MYPRAYER_ENVIRONMENT;
  const refusals: string[] = [];
  if (mode !== 'development') {
    for (const name of ['MYPRAYER_DEMO_MODE', 'MYPRAYER_DEV_SHARED_LOGIN']) if (env[name]) refusals.push(name + ' is only allowed in isolated development');
  }
  if (mode === 'development' && env.NODE_ENV === 'production') refusals.push('development environment with NODE_ENV=production');
  if (env.MYPRAYER_DEV_SHARED_LOGIN && env.MYPRAYER_DEV_SHARED_LOGIN !== 'enabled') refusals.push('MYPRAYER_DEV_SHARED_LOGIN must be exactly "enabled" or unset');
  if (env.MYPRAYER_FULL_AUTH && env.MYPRAYER_FULL_AUTH !== 'enabled') refusals.push('MYPRAYER_FULL_AUTH must be exactly "enabled" or unset');
  return refusals;
}
