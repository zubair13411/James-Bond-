/**
 * Cloudflare Pages API bridge.
 *
 * Keep the existing Cloudflare Worker as the authoritative API so that
 * D1-backed player saves, world manifests, and R2 streaming remain intact.
 * The Pages project binds ATLAS_API to the production "james-bond" Worker.
 * Requests are forwarded unchanged to preserve method, headers, cookies, and byte ranges.
 */
interface Env {
  ATLAS_API: {
    fetch(request: Request): Promise<Response>;
  };
}

export const onRequest = async ({
  request,
  env,
}: {
  request: Request;
  env: Env;
}): Promise<Response> => {
  return env.ATLAS_API.fetch(request);
};
