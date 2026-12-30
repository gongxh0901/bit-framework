import { Platform } from "@gongxh/bit-core";
import { AlipayAds } from "./alipay/AlipayAds";
import { AlipayCommon } from "./alipay/AlipayCommon";
import { BytedanceAds } from "./bytedance/BytedanceAds";
import { BytedanceCommon } from "./bytedance/BytedanceCommon";
import type { IMiniRewardAds } from "./interface/IMiniAds";
import type { IMiniCommon } from "./interface/IMiniCommon";
import { WechatAds } from "./wechat/WechatAds";
import { WechatCommon } from "./wechat/WechatCommon";

let common: IMiniCommon = null;
let ad: IMiniRewardAds = null;

/** MiniHelper 与直接创建的支付实例共用同一份平台信息。 */
export function getMiniCommon<T extends IMiniCommon>(): T {
    if (!common) {
        if (Platform.isWX) {
            common = new WechatCommon();
        } else if (Platform.isAlipay) {
            common = new AlipayCommon();
            // 保留支付宝首次创建基础服务时初始化广告的行为。
            ad = new AlipayAds();
        } else if (Platform.isBytedance) {
            common = new BytedanceCommon();
        }
    }
    return common as T;
}

export function getMiniAd<T extends IMiniRewardAds>(): T {
    if (!ad) {
        if (Platform.isWX) {
            ad = new WechatAds();
        } else if (Platform.isAlipay) {
            ad = new AlipayAds();
        } else if (Platform.isBytedance) {
            ad = new BytedanceAds();
        }
    }
    return ad as T;
}
