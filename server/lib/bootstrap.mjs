// First-run administrator provisioning for an empty self-hosted database.
// Credentials are read only from deployment environment variables and never logged.
// Once any user exists, this bootstrap is permanently skipped.
export const bootstrapEnabled = () => Boolean(process.env.BOOTSTRAP_ADMIN_EMAIL || process.env.BOOTSTRAP_ADMIN_PASSWORD);
