import type { IHeader } from "../interface/IHeader";

/** HeaderManager 按名称维护实例。多个窗口共用同一资源栏时，只适配一次。 */
export const headerInstances = new Map<string, IHeader>();

export function adaptHeaders(): void {
    for (const header of headerInstances.values()) {
        header._adapted();
    }
}
