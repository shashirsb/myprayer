// Startup guard for non-development environments: fixture flags in the account or credential stores mean synthetic data is still present.
export const syntheticFilter = { $or: [{ synthetic: true }, { developmentTester: true }, { fixtureId: { $exists: true } }, { demoOtpPhone: { $exists: true } }] };
export async function syntheticPresent(db: { collection(name: string): { countDocuments(filter: object, options?: object): Promise<number> } }) {
  for (const name of ['staff_accounts', 'staff_credentials']) if (await db.collection(name).countDocuments(syntheticFilter, { limit: 1 }) > 0) return true;
  return false;
}
