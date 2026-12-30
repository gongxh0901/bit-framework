import { HotUpdateManager } from "./HotUpdateManager";
import { HotUpdateTask } from "./HotUpdateTask";

export { HotUpdateCode } from "./HotUpdateTask";

/** 对外保留无参构造，直接创建的实例使用管理器的当前配置。 */
export class HotUpdate extends HotUpdateTask {
    constructor() {
        super(HotUpdateManager.getInstance);
    }
}
