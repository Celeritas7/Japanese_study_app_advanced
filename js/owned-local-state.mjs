// Legacy keys have no proven owner. Keep their bytes unchanged; new account
// records use a distinct namespace and are never inferred from old content.
export function ownedKey(key, userId) {
  if (typeof key !== 'string' || !key || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(userId || ''))
    throw new Error('Verified owner is required for account-local work');
  return key + ':account:' + userId;
}
