/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」后端服务的组成部分，属专有代码。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.service.support;

import com.mftb.admin.common.BusinessException;
import com.mftb.admin.service.impl.AdDisplayAssetService;

/** 定价活动示例图的 object_key 归一与校验，避免公共定价基类跨域引用素材服务。 */
public final class AdPricingExampleImg {

    private AdPricingExampleImg() {
    }

    public static String normalize(String value) {
        if (value == null) {
            return null;
        }
        String trimmed = value.trim();
        if (trimmed.isEmpty()) {
            return null;
        }
        if (!AdDisplayAssetService.isValidObjectKey(trimmed)) {
            throw new BusinessException(400, "非法的圖片標識");
        }
        return trimmed;
    }
}
