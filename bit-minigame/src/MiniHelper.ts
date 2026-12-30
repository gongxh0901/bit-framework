/**
 * @Author: Gongxh
 * @Date: 2025-04-11
 * @Description: 小游戏辅助类
 */

import { Platform } from "@gongxh/bit-core";
import { AlipayPay } from "./alipay/AlipayPay";
import { BytedancePay } from "./bytedance/BytedancePay";
import type { IMiniRewardAds } from "./interface/IMiniAds";
import type { IMiniCommon } from "./interface/IMiniCommon";
import type { IMiniPay } from "./interface/IMiniPay";
import { getMiniAd, getMiniCommon } from "./MiniServices";
import { WechatPay } from "./wechat/WechatPay";

export class MiniHelper {
    /** 支付 */
    private static _pay: IMiniPay = null;

    public static common<T extends IMiniCommon>(): T {
        return getMiniCommon<T>();
    }

    public static ad<T extends IMiniRewardAds>(): T {
        return getMiniAd<T>();
    }

    public static pay<T extends IMiniPay>(): T {
        if (!this._pay) {
            if (Platform.isWX) {
                this._pay = new WechatPay();
            } else if (Platform.isAlipay) {
                this._pay = new AlipayPay();
            } else if (Platform.isBytedance) {
                this._pay = new BytedancePay();
            }
        }
        return this._pay as T;
    }
}