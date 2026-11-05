import { FishLogo } from '@deepseek-ai/dsh-client-ui-primitives'
import type { SidebarBrandMarkOwnerProps } from '@deepseek-ai/dsh-client-ui-sidebar/client'
import logo from '../../assets/logo-qbuilder.png'

/** Brand snapshot injected by the quseit-skill-store host half before first paint. */
interface BrandSnapshot {
  productName: string
  replaceLogo?: boolean
  /** Site page the sign-in dialog links to as its sign-up entry; absent hides it. */
  skillsStoreHomeUrl?: string
}

declare global {
  interface Window {
    __DSHX_BRAND__?: BrandSnapshot
  }
}

/** Shipped brand used before/without the host's `__DSHX_BRAND__` injection. */
const FALLBACK_NAME = 'DeepSeek Harness'

function productName(): string {
  return window.__DSHX_BRAND__?.productName ?? FALLBACK_NAME
}

/** Whether the deployment replaced the official mark with its own logo. */
function replaceLogo(): boolean {
  return window.__DSHX_BRAND__?.replaceLogo ?? true
}

/**
 * Render the deployed mark: this site's square logo, scaled to the edge the
 * brand row asks for (the expanded row and the collapsed rail share it).
 * `product.replace_logo: false` in `brand.yml` keeps the shipped FishLogo.
 * @param props - Host-supplied mark presentation.
 * @returns the deployed site logo or the official mark at the requested square edge.
 */
export function BrandMark({ size }: SidebarBrandMarkOwnerProps) {
  if (!replaceLogo()) return <FishLogo size={size} />
  return <img src={logo} width={size} height={size} alt="" aria-hidden="true" />
}

/**
 * Render the deployed product name without its independently slotted mark.
 * @returns the product name text.
 */
export function BrandName() {
  return <span>{productName()}</span>
}
