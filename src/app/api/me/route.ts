import { requireIdentity } from "src/server/auth/identity";
import { getPlayerService } from "src/server/db/provider";
import { endpoint } from "src/server/http/response";
export const runtime = "nodejs";
export async function GET(request: Request) {
  return endpoint(async () => {
    const identity = await requireIdentity(request.headers);
    const service = await getPlayerService();
    const player = identity.isAnonymous ? await service.current(identity.id) : await service.resolve(identity);
    return { ...player, isAnonymous: identity.isAnonymous };
  });
}
