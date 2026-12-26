/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」后端服务的组成部分，属专有代码。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.service;

import com.baomidou.mybatisplus.core.MybatisConfiguration;
import com.baomidou.mybatisplus.core.metadata.TableInfoHelper;
import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import com.mftb.admin.annotation.RequirePermission;
import com.mftb.admin.common.BusinessException;
import com.mftb.admin.controller.MerchantStoreScoreController;
import com.mftb.admin.dto.AdAlgorithmVO;
import com.mftb.admin.dto.OrganicScoreConfigVO;
import com.mftb.admin.dto.OrganicScoreRuleVO;
import com.mftb.admin.dto.PageResult;
import com.mftb.admin.entity.BizMerchantGroup;
import com.mftb.admin.entity.BizStore;
import com.mftb.admin.mapper.BizMerchantGroupMapper;
import com.mftb.admin.mapper.BizStoreMapper;
import com.mftb.admin.security.StoreScopeGuard;
import org.apache.ibatis.builder.MapperBuilderAssistant;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.security.core.context.SecurityContextHolder;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

class MerchantStoreScoreServiceTest {

    private final StoreScopeGuard scope = mock(StoreScopeGuard.class);
    private final BizStoreMapper stores = mock(BizStoreMapper.class);
    private final BizMerchantGroupMapper groups = mock(BizMerchantGroupMapper.class);
    private final OrganicScoreService organic = mock(OrganicScoreService.class);
    private final AdAlgorithmService algorithms = mock(AdAlgorithmService.class);
    private final MerchantStoreScoreService service = new MerchantStoreScoreService(scope, stores, groups, organic, algorithms);

    @BeforeEach
    void initTableInfo() {
        SecurityContextHolder.clearContext();
        TableInfoHelper.initTableInfo(new MapperBuilderAssistant(new MybatisConfiguration(), ""), BizStore.class);
    }

    @Test
    void deliveryUsesGlobalConfigAndAuthorizedStores() {
        when(scope.allowedStoreIds()).thenReturn(List.of(1L));
        when(stores.selectOne(any())).thenReturn(store());
        when(stores.selectPage(any(Page.class), any())).thenReturn(page(store()));
        BizMerchantGroup group = new BizMerchantGroup();
        group.setId(10L);
        group.setGroupCode("G1");
        group.setGroupName("集團一");
        when(groups.selectBatchIds(any())).thenReturn(List.of(group));
        OrganicScoreConfigVO config = new OrganicScoreConfigVO();
        OrganicScoreRuleVO rule = new OrganicScoreRuleVO();
        rule.setRuleCode("STB_20");
        rule.setName("服務質量");
        rule.setDimension(2);
        rule.setMode(1);
        rule.setStatus(1);
        rule.setScore(99);
        rule.setBuiltin(1);
        config.setDimensions(List.of());
        config.setRules(List.of(rule));
        when(organic.getConfig()).thenReturn(config);

        MerchantStoreScoreService.Source result = service.source(1, "flashBee", "S1");

        assertThat(result.businessType()).isEqualTo(1);
        assertThat(result.config().rules()).singleElement().satisfies(value -> {
            assertThat(value.id()).isEqualTo("STB_20");
            assertThat(value.score()).isEqualTo(99);
        });
        assertThat(result.algorithm()).isNull();
        assertThat(result.stores()).singleElement().satisfies(value -> {
            assertThat(value.storeCode()).isEqualTo("S1");
            assertThat(value.groupCode()).isEqualTo("G1");
        });
        verify(scope).assertStoreAllowed("S1");
    }

    @Test
    void groupBuyUsesStoreAlgorithmScoringInsteadOfGlobalConfig() {
        when(scope.allowedStoreIds()).thenReturn(List.of(1L));
        when(stores.selectOne(any())).thenReturn(store());
        when(stores.selectPage(any(Page.class), any())).thenReturn(page(store()));
        when(groups.selectBatchIds(any())).thenReturn(List.of());
        AdAlgorithmVO algorithm = new AdAlgorithmVO();
        algorithm.setAlgoCode("GB-A1");
        algorithm.setAlgoName("團購門店自然流量");
        algorithm.setAlgoType(7);
        algorithm.setBrand("flashBee");
        algorithm.setStatus(1);
        algorithm.setParams("{\"schemaVersion\":1,\"targetType\":1,\"applicableBusinessTypes\":[2],\"revision\":3,"
                + "\"scoring\":{\"rules\":[{\"id\":\"GB_STB_05\",\"name\":\"活動加分\",\"status\":1}]}}");
        when(algorithms.query(any())).thenReturn(new PageResult<>(List.of(algorithm), 1L));

        MerchantStoreScoreService.Source result = service.source(2, "flashBee", "S1");

        assertThat(result.businessType()).isEqualTo(2);
        assertThat(result.config()).isNull();
        assertThat(result.algorithm()).isNotNull();
        assertThat(result.algorithm().code()).isEqualTo("GB-A1");
        assertThat(result.algorithm().revision()).isEqualTo(3);
        assertThat(result.algorithm().scoring()).containsKey("rules");
    }

    @Test
    void groupBuyRejectsProductAlgorithm() {
        when(scope.allowedStoreIds()).thenReturn(List.of(1L));
        when(stores.selectOne(any())).thenReturn(store());
        when(stores.selectPage(any(Page.class), any())).thenReturn(page(store()));
        when(groups.selectBatchIds(any())).thenReturn(List.of());
        AdAlgorithmVO algorithm = algorithm("{\"schemaVersion\":1,\"targetType\":2,\"applicableBusinessTypes\":[2],\"revision\":1,\"scoring\":{\"rules\":[]}}");
        when(algorithms.query(any())).thenReturn(new PageResult<>(List.of(algorithm), 1L));

        assertThat(service.source(2, "flashBee", "S1").algorithm()).isNull();
    }

    @Test
    void groupBuyWithMultipleCandidatesDoesNotPickFirst() {
        when(scope.allowedStoreIds()).thenReturn(List.of(1L));
        when(stores.selectOne(any())).thenReturn(store());
        when(stores.selectPage(any(Page.class), any())).thenReturn(page(store()));
        when(groups.selectBatchIds(any())).thenReturn(List.of());
        AdAlgorithmVO first = algorithm("{\"schemaVersion\":1,\"targetType\":1,\"applicableBusinessTypes\":[2],\"revision\":1,\"scoring\":{\"rules\":[]}}");
        AdAlgorithmVO second = algorithm("{\"schemaVersion\":1,\"targetType\":1,\"applicableBusinessTypes\":[2],\"revision\":2,\"scoring\":{\"rules\":[]}}");
        second.setAlgoCode("GB-A2");
        when(algorithms.query(any())).thenReturn(new PageResult<>(List.of(first, second), 2L));

        assertThat(service.source(2, "flashBee", "S1").algorithm()).isNull();
    }

    @Test
    void groupBuyStoreWithoutBusinessReturnsDisabledState() {
        when(scope.allowedStoreIds()).thenReturn(List.of(1L));
        when(stores.selectOne(any())).thenReturn(store("1"));

        MerchantStoreScoreService.Source result = service.source(2, "flashBee", "S1");

        assertThat(result.businessEnabled()).isFalse();
        assertThat(result.message()).contains("尚未開通團購到店業務").contains("暫無團購到店權重分");
        assertThat(result.config()).isNull();
        assertThat(result.algorithm()).isNull();
        assertThat(result.stores()).isEmpty();
        verifyNoInteractions(organic, algorithms);
    }

    @Test
    void invalidOrMissingParametersAreRejectedBeforeQuerying() {
        assertThatThrownBy(() -> service.source(null, "flashBee", "S1"))
                .isInstanceOf(BusinessException.class).hasMessageContaining("業務類型");
        assertThatThrownBy(() -> service.source(3, "flashBee", "S1"))
                .isInstanceOf(BusinessException.class).hasMessageContaining("業務類型");
        assertThatThrownBy(() -> service.source(1, "other", "S1"))
                .isInstanceOf(BusinessException.class).hasMessageContaining("品牌與門店");
    }

    @Test
    void emptyStoreScopeFailsClosed() {
        when(scope.allowedStoreIds()).thenReturn(List.of());
        assertThatThrownBy(() -> service.source(1, "flashBee", "S1"))
                .isInstanceOf(BusinessException.class).hasMessageContaining("無權");
    }

    @Test
    void controllerKeepsMerchantSalesPermissionAnchor() throws Exception {
        RequirePermission permission = MerchantStoreScoreController.class
                .getMethod("storeSource", Integer.class, String.class, String.class)
                .getAnnotation(RequirePermission.class);
        assertThat(permission.menu()).isEqualTo("ad-sales");
    }

    private static AdAlgorithmVO algorithm(String params) {
        AdAlgorithmVO algorithm = new AdAlgorithmVO();
        algorithm.setAlgoCode("GB-A1");
        algorithm.setAlgoName("團購門店自然流量");
        algorithm.setAlgoType(7);
        algorithm.setBrand("flashBee");
        algorithm.setStatus(1);
        algorithm.setParams(params);
        return algorithm;
    }

    private static Page<BizStore> page(BizStore store) {
        Page<BizStore> page = new Page<>(1, 200);
        page.setRecords(List.of(store));
        page.setTotal(1);
        return page;
    }

    private static BizStore store() {
        return store("1,3");
    }

    private static BizStore store(String bizChannel) {
        BizStore store = new BizStore();
        store.setId(1L);
        store.setGroupId(10L);
        store.setStoreCode("S1");
        store.setStoreName("門店一");
        store.setBrand("flashBee,mFood");
        store.setBizChannel(bizChannel);
        store.setRegion(1);
        store.setBusinessStatus(1);
        return store;
    }
}
