import { requireIdentity } from "src/server/auth/identity";
import { getPlayerService } from "src/server/db/provider";
import { endpoint, requireOrigin } from "src/server/http/response";
export const runtime = "nodejs";
export async function POST(request: Request) {
  return endpoint(async () => {
    requireOrigin(request);
    const identity = await requireIdentity(request.headers);
    return (await getPlayerService()).saveResult(identity.id, await request.json());
  });
}
