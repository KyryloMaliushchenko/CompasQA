/**
 * Xray Cloud's regions, with the host each one is — the agent's list in
 * src/testManagement/xrayMapping.ts, named for a person. A test in the server keeps the two the same.
 */
export const XRAY_REGIONS = {
  global: 'Global (xray.cloud.getxray.app)',
  us: 'United States (us.xray.cloud.getxray.app)',
  eu: 'Europe (eu.xray.cloud.getxray.app)',
  au: 'Australia (au.xray.cloud.getxray.app)',
} as const
export type XrayRegion = keyof typeof XRAY_REGIONS
