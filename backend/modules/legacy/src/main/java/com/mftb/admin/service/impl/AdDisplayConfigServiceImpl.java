/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」后端服务的组成部分，属专有代码。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.service.impl;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.mftb.admin.common.BusinessException;
import com.mftb.admin.dto.AdDisplayConfigSaveRequest;
import com.mftb.admin.dto.AdDisplayConfigVO;
import com.mftb.admin.entity.AdDisplayConfig;
import com.mftb.admin.mapper.AdDisplayConfigMapper;
import com.mftb.admin.service.AdDisplayConfigService;
import com.mftb.admin.util.OperatorResolver;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.format.DateTimeFormatter;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * 广告展示配置服务实现（卡片级：广告类型 × 业务频道）
 * <p>
 * 停售裁决以本服务为唯一真源：定价列表与下单接口都走 {@link #isSalesEnabled} /
 * {@link #assertSalesEnabled}，前端禁用只是体验层。
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class AdDisplayConfigServiceImpl implements AdDisplayConfigService {

    private static final DateTimeFormatter TIME_FORMAT = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss");

    /** 展示配置频道：1=外卖到家 2=团购到店 */
    private static final int CHANNEL_DELIVERY = 1;
    private static final int CHANNEL_GROUP_BUY = 2;

    private final AdDisplayConfigMapper configMapper;
    private final OperatorResolver operatorResolver;

    @Override
    public AdDisplayConfigVO get(Integer algoType, Integer channel, String brand) {
        AdDisplayConfig entity = findEffective(algoType, channel, brand);
        return entity == null ? defaults(algoType, channel, brand) : toVO(entity);
    }

    @Override
    public List<AdDisplayConfigVO> listByChannel(Integer channel, String brand) {
        LambdaQueryWrapper<AdDisplayConfig> wrapper = new LambdaQueryWrapper<>();
        if (channel != null) {
            wrapper.eq(AdDisplayConfig::getChannel, channel);
        }
        List<AdDisplayConfig> rows = configMapper.selectList(wrapper);
        Map<Integer, AdDisplayConfig> byType = new LinkedHashMap<>();
        for (AdDisplayConfig row : rows) {
            if (row.getAlgoType() == null) {
                continue;
            }
            if (row.getBrand() == null) {
                byType.putIfAbsent(row.getAlgoType(), row);
            }
        }
        if (brand != null) {
            for (AdDisplayConfig row : rows) {
                if (row.getAlgoType() != null && brand.equals(row.getBrand())) {
                    byType.put(row.getAlgoType(), row);
                }
            }
        }
        return byType.values().stream().map(this::toVO).toList();
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public AdDisplayConfigVO save(Integer algoType, Integer channel, String brand, AdDisplayConfigSaveRequest request) {
        requireValidTarget(algoType, channel);
        if (request == null) {
            throw new BusinessException(400, "缺少配置內容");
        }
        String normalizedBrand = trimToNull(brand);
        String slogan = trimToNull(request.getSlogan());
        if (slogan != null && slogan.length() > 20) {
            throw new BusinessException(400, "廣告宣傳語最多 20 字");
        }
        AdDisplayConfig entity = findExact(algoType, channel, normalizedBrand);
        boolean isNew = entity == null;
        if (isNew) {
            entity = new AdDisplayConfig();
            entity.setAlgoType(algoType);
            entity.setChannel(channel);
            entity.setBrand(normalizedBrand);
        }
        // null 视为保持开启：只有显式 false 才停售，避免漏传字段把在售广告误停
        entity.setSalesEnabled(Boolean.FALSE.equals(request.getSalesEnabled()) ? 0 : 1);
        entity.setCoverImg(requireValidImageKey(request.getCoverImg()));
        entity.setIntroImg(requireValidImageKey(request.getIntroImg()));
        entity.setExampleImg(requireValidImageKey(request.getExampleImg()));
        entity.setSlogan(slogan);
        entity.setUpdatedBy(operatorResolver.currentOperatorName());
        if (isNew) {
            configMapper.insert(entity);
        } else {
            configMapper.updateById(entity);
        }
        log.info("廣告展示配置已保存: algoType={}, channel={}, brand={}, salesEnabled={}, operator={}",
                algoType, channel, normalizedBrand, entity.getSalesEnabled(), entity.getUpdatedBy());
        return toVO(entity);
    }

    @Override
    public boolean isSalesEnabled(Integer algoType, Integer channel, String brand) {
        if (algoType == null || channel == null) {
            // 口径不明的调用不拦：停售必须由明确的（类型×频道）触发，避免误伤存量下单链路
            return true;
        }
        AdDisplayConfig entity = findEffective(algoType, channel, brand);
        return entity == null || entity.getSalesEnabled() == null || entity.getSalesEnabled() == 1;
    }

    @Override
    public void assertSalesEnabled(Integer algoType, Integer channel, String brand) {
        if (!isSalesEnabled(algoType, channel, brand)) {
            throw new BusinessException(422, "該廣告已停售，無法購買");
        }
    }

    private AdDisplayConfig findEffective(Integer algoType, Integer channel, String brand) {
        if (brand != null) {
            AdDisplayConfig scoped = findExact(algoType, channel, brand);
            if (scoped != null) {
                return scoped;
            }
        }
        return findExact(algoType, channel, null);
    }

    private AdDisplayConfig findExact(Integer algoType, Integer channel, String brand) {
        LambdaQueryWrapper<AdDisplayConfig> wrapper = new LambdaQueryWrapper<AdDisplayConfig>()
                .eq(AdDisplayConfig::getAlgoType, algoType)
                .eq(AdDisplayConfig::getChannel, channel);
        if (brand == null) {
            wrapper.isNull(AdDisplayConfig::getBrand);
        } else {
            wrapper.eq(AdDisplayConfig::getBrand, brand);
        }
        return configMapper.selectOne(wrapper);
    }

    private void requireValidTarget(Integer algoType, Integer channel) {
        if (algoType == null || algoType <= 0) {
            throw new BusinessException(400, "非法的廣告類型");
        }
        if (channel == null || (channel != CHANNEL_DELIVERY && channel != CHANNEL_GROUP_BUY)) {
            throw new BusinessException(400, "非法的業務頻道");
        }
    }

    /** 图片只接受本服务上传接口产出的 object_key；空串视为清空 */
    private String requireValidImageKey(String value) {
        String trimmed = trimToNull(value);
        if (trimmed == null) {
            return null;
        }
        if (!AdDisplayAssetService.isValidObjectKey(trimmed)) {
            throw new BusinessException(400, "圖片標識非法，請重新上傳");
        }
        return trimmed;
    }

    private static String trimToNull(String value) {
        if (value == null) {
            return null;
        }
        String trimmed = value.trim();
        return trimmed.isEmpty() ? null : trimmed;
    }

    private AdDisplayConfigVO defaults(Integer algoType, Integer channel, String brand) {
        AdDisplayConfigVO vo = new AdDisplayConfigVO();
        vo.setAlgoType(algoType);
        vo.setChannel(channel);
        vo.setBrand(brand);
        vo.setSalesEnabled(Boolean.TRUE);
        return vo;
    }

    private AdDisplayConfigVO toVO(AdDisplayConfig entity) {
        AdDisplayConfigVO vo = new AdDisplayConfigVO();
        vo.setAlgoType(entity.getAlgoType());
        vo.setChannel(entity.getChannel());
        vo.setBrand(entity.getBrand());
        vo.setSalesEnabled(entity.getSalesEnabled() == null || entity.getSalesEnabled() == 1);
        vo.setCoverImg(entity.getCoverImg());
        vo.setIntroImg(entity.getIntroImg());
        vo.setExampleImg(entity.getExampleImg());
        vo.setSlogan(entity.getSlogan());
        vo.setUpdatedBy(entity.getUpdatedBy());
        vo.setUpdatedAt(entity.getUpdatedAt() == null ? null : entity.getUpdatedAt().format(TIME_FORMAT));
        return vo;
    }
}
