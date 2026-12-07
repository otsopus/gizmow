import { handleRequest } from '../_shared/endpoint.ts'

Deno.serve(req => handleRequest(req, async ({ confirmed, expectedOwner }, rpc, reply) => {
  if (confirmed !== true || typeof expectedOwner !== 'string' ||
      !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(expectedOwner)) {
    return reply(400, { error: 'Confirm deletion of your signed-in Recall Club account.' })
  }
  const decision = await rpc('authorize_account_deletion', { expected_owner: expectedOwner })
  if (!decision || typeof decision !== 'object' || !('status' in decision)) {
    return reply(403, { error: 'Could not verify deletion authorization.' })
  }
  if (decision.status === 'reauthenticate') {
    return reply(409, { code: 'reauthenticate', error: 'Sign in again with Google, then confirm deletion.' })
  }
  if (!('owner' in decision) || decision.owner !== expectedOwner) {
    return reply(403, { error: 'Owner access required.' })
  }
  if (decision.status === 'deleted') return reply(200, { deleted: true })
  if (decision.status !== 'authorized') return reply(403, { error: 'Owner access required.' })

  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!key) return reply(503, { error: 'The Auth admin credential is unavailable.' })
  const response = await fetch(Deno.env.get('SUPABASE_URL') + '/auth/v1/admin/users/' + decision.owner, {
    method: 'DELETE',
    headers: { apikey: key, Authorization: 'Bearer ' + key },
    signal: AbortSignal.timeout(20000),
  })
  if (!response.ok) return reply(502, { error: 'Supabase could not confirm account deletion. Try again.' })
  return reply(200, { deleted: true })
}))
