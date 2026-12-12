/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.service.impl;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import com.mftb.admin.common.BusinessException;
import com.mftb.admin.dto.BrandQuery;
import com.mftb.admin.dto.BrandRequest;
import com.mftb.admin.dto.BrandVO;
import com.mftb.admin.dto.PageResult;
import com.mftb.admin.entity.BizBrand;
import com.mftb.admin.mapper.BizBrandMapper;
import com.mftb.admin.service.BrandService;
import com.mftb.admin.util.OperatorResolver;
import lombok.RequiredArgsConstructor;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;

import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * 集团门店品牌库服务实现
 */
@Service
@RequiredArgsConstructor
public class BrandServiceImpl implements BrandService {

    /** 状态白名单：1=启用 2=停用 */
    private static final Set<Integer> STATUS_CODES = Set.of(1, 2);

    private final BizBrandMapper brandMapper;
    private final JdbcTemplate jdbcTemplate;
    private final OperatorResolver operatorResolver;

    @Override
    public PageResult<BrandVO> list(BrandQuery query) {
        LambdaQueryWrapper<BizBrand> wrapper = new LambdaQueryWrapper<>();
        if (StringUtils.hasText(query.getKeyword())) {
            String kw = query.getKeyword().trim();
            wrapper.and(w -> w.like(BizBrand::getBrandName, kw)
                    .or().like(BizBrand::getBrandNameEn, kw)
                    .or().like(BizBrand::getBrandCode, kw));
        }
        wrapper.eq(query.getStatus() != null, BizBrand::getStatus, query.getStatus());
        wrapper.orderByAsc(BizBrand::getId);

        Page<BizBrand> page = new Page<>(PageResult.normalizePage(query.getPage()), PageResult.normalizeSize(query.getSize()));
        Page<BizBrand> result = brandMapper.selectPage(page, wrapper);
        // 门店数一次取回，避免逐条查库（门店 brand 字段是逗号分隔码值）
        Map<String, Long> storeCountByCode = loadStoreCountByBrandCode();
        List<BrandVO> records = result.getRecords().stream()
                .map(brand -> BrandVO.from(brand, storeCountByCode.getOrDefault(brand.getBrandCode(), 0L)))
                .toList();
        return new PageResult<>(records, result.getTotal());
    }

    @Override
    public BrandVO create(BrandRequest request) {
        String code = request.getBrandCode().trim();
        if (brandMapper.selectCount(new LambdaQueryWrapper<BizBrand>().eq(BizBrand::getBrandCode, code)) > 0) {
            throw new BusinessException(422, "品牌碼值已存在: " + code);
        }
        BizBrand brand = new BizBrand();
        brand.setBrandCode(code);
        brand.setBrandName(request.getBrandName().trim());
        brand.setBrandNameEn(trimToNull(request.getBrandNameEn()));
        brand.setStatus(normalizeStatus(request.getStatus()));
        brand.setUpdatedBy(operatorResolver.currentOperatorName());
        brand.setDeleted(0);
        brandMapper.insert(brand);
        return BrandVO.from(brand, countStoresByBrandCode(code));
    }

    @Override
    public BrandVO update(Long id, BrandRequest request) {
        BizBrand brand = requireBrand(id);
        String code = request.getBrandCode().trim();
        if (!code.equals(brand.getBrandCode())) {
            // 门店按码值关联，改码会静默断开关联，故直接拒绝
            throw new BusinessException(422, "品牌碼值創建後不可修改");
        }
        brand.setBrandName(request.getBrandName().trim());
        brand.setBrandNameEn(trimToNull(request.getBrandNameEn()));
        brand.setStatus(normalizeStatus(request.getStatus()));
        brand.setUpdatedBy(operatorResolver.currentOperatorName());
        brandMapper.updateById(brand);
        return BrandVO.from(brand, countStoresByBrandCode(code));
    }

    @Override
    public void delete(Long id) {
        BizBrand brand = requireBrand(id);
        long storeCount = countStoresByBrandCode(brand.getBrandCode());
        if (storeCount > 0) {
            throw new BusinessException("該品牌下還有 " + storeCount + " 家門店，請先調整門店所屬品牌後再刪除");
        }
        brand.setUpdatedBy(operatorResolver.currentOperatorName());
        brandMapper.updateById(brand);
        // @TableLogic 字段会被 updateById 忽略，必须用 deleteById 触发逻辑删除
        brandMapper.deleteById(id);
    }

    private BizBrand requireBrand(Long id) {
        BizBrand brand = brandMapper.selectById(id);
        if (brand == null) {
            throw new BusinessException(404, "品牌不存在");
        }
        return brand;
    }

    /** 状态归一化：不传按启用，非法值 422（不静默丢弃前端传值）。 */
    private static Integer normalizeStatus(Integer status) {
        if (status == null) {
            return 1;
        }
        if (!STATUS_CODES.contains(status)) {
            throw new BusinessException(422, "非法的品牌狀態: " + status);
        }
        return status;
    }

    private static String trimToNull(String value) {
        if (!StringUtils.hasText(value)) {
            return null;
        }
        return value.trim();
    }

    /** 单个品牌的关联门店数（REPLACE 兼容 'flashBee, mFood' 这类带空格写法）。 */
    private long countStoresByBrandCode(String brandCode) {
        Long count = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM biz_store WHERE deleted = 0 AND FIND_IN_SET(?, REPLACE(brand, ' ', '')) > 0",
                Long.class, brandCode);
        return count != null ? count : 0L;
    }

    /** 全量品牌码值 → 门店数（一次查询，按逗号拆分累加）。 */
    private Map<String, Long> loadStoreCountByBrandCode() {
        Map<String, Long> counts = new HashMap<>();
        jdbcTemplate.query(
                "SELECT brand, COUNT(*) AS cnt FROM biz_store "
                        + "WHERE deleted = 0 AND brand IS NOT NULL AND brand <> '' GROUP BY brand",
                rs -> {
                    String brand = rs.getString("brand");
                    long cnt = rs.getLong("cnt");
                    for (String code : brand.split(",")) {
                        String trimmed = code.trim();
                        if (!trimmed.isEmpty()) {
                            counts.merge(trimmed, cnt, Long::sum);
                        }
                    }
                });
        return counts;
    }
}
