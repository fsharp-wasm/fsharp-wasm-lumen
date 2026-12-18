// The page of the platform is served below a preview path; here it is served at the root, so there is no prefix.
// (src/game/lumen-host.ts imports this module as "@/lib/preview-path-prefix": the e2e bundle maps that name to this file.)
export const previewPathPrefix = (_hostname: string, _pathname: string): string => "";
