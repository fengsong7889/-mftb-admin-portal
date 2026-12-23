/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」后端服务的组成部分，属专有代码。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.service;

import com.baomidou.mybatisplus.annotation.DbType;
import com.baomidou.mybatisplus.core.MybatisConfiguration;
import com.baomidou.mybatisplus.extension.plugins.MybatisPlusInterceptor;
import com.baomidou.mybatisplus.extension.plugins.inner.PaginationInnerInterceptor;
import com.baomidou.mybatisplus.extension.spring.MybatisSqlSessionFactoryBean;
import com.mftb.admin.annotation.RequirePermission;
import com.mftb.admin.common.BusinessException;
import com.mftb.admin.controller.AdMerchantScoreController;
import com.mftb.admin.dto.AdAlgorithmQuery;
import com.mftb.admin.dto.AdAlgorithmVO;
import com.mftb.admin.dto.PageResult;
import com.mftb.admin.mapper.AdWaterfallMapper;
import com.mftb.admin.mapper.BizMerchantGroupMapper;
import com.mftb.admin.mapper.BizStoreMapper;
import com.mftb.admin.mapper.GroupbuyDistrictMapper;
import com.mftb.admin.mapper.GroupbuyProductMapper;
import com.mftb.admin.mapper.GroupbuyProductStoreMapper;
import com.mftb.admin.mapper.GroupbuyStoreCategoryMapper;
import com.mftb.admin.security.StoreScopeGuard;
import org.h2.jdbcx.JdbcDataSource;
import org.junit.jupiter.api.Test;
import org.mybatis.spring.SqlSessionTemplate;
import org.springframework.jdbc.core.JdbcTemplate;

import java.util.Arrays;
import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

public class AdMerchantScoreReadServiceTest {
    @Test
    void productAndCountAreFilteredBeforePagingAndRefsStayInTheSameScope() throws Exception {
        JdbcDataSource dataSource = new JdbcDataSource();
        dataSource.setURL("jdbc:h2:mem:merchant_score_" + UUID.randomUUID().toString().replace("-", "") + ";MODE=MySQL;DB_CLOSE_DELAY=-1");
        JdbcTemplate jdbc = new JdbcTemplate(dataSource);
        jdbc.execute("CREATE ALIAS FIND_IN_SET FOR '" + getClass().getName() + ".findInSet'");
        jdbc.execute("CREATE TABLE biz_store (id BIGINT PRIMARY KEY, store_code VARCHAR(40), store_name VARCHAR(80), "
                + "group_id BIGINT, region INT, custom_district_id BIGINT, business_status INT, brand VARCHAR(40), biz_channel VARCHAR(40), deleted INT)");
        jdbc.execute("CREATE TABLE biz_groupbuy_product (id BIGINT PRIMARY KEY, product_code VARCHAR(40), product_name VARCHAR(80), "
                + "category_name VARCHAR(80), enabled INT, updated_at TIMESTAMP, channel VARCHAR(40), deleted INT)");
        jdbc.execute("CREATE TABLE biz_groupbuy_product_store (id BIGINT PRIMARY KEY, product_id BIGINT, store_id BIGINT, "
                + "created_by VARCHAR(80), created_at TIMESTAMP)");
        jdbc.update("INSERT INTO biz_store VALUES (1,'S1','本店',null,1,null,1,'flashBee','1,3',0), "
                + "(2,'S2','其他門店',null,2,null,1,'flashBee','3',0), (3,'S3','其他品牌',null,3,null,1,'mFood','3',0), "
                + "(4,'S4','到家門店',null,4,null,1,'flashBee','1',0), (5,'S5','已刪門店',null,5,null,1,'flashBee','3',1)");
        jdbc.update("INSERT INTO biz_groupbuy_product VALUES (1,'P1','跨店商品','餐飲',1,null,'groupBuy',0), "
                + "(2,'P2','其他門店商品',null,1,null,'groupBuy',0), (3,'P3','外賣商品',null,1,null,'delivery',0), "
                + "(4,'P4','有授權商品',null,0,null,'groupBuy',0), (5,'P5','已刪商品',null,1,null,'groupBuy',1), "
                + "(6,'P6','未綁商品',null,1,null,'groupBuy',0)");
        jdbc.update("INSERT INTO biz_groupbuy_product_store (id, product_id, store_id) VALUES (1,1,1), (2,1,2), (3,1,3), (4,1,4), (5,1,5), "
                + "(6,2,2), (7,3,1), (8,4,1), (9,5,1)");
        MybatisConfiguration configuration = new MybatisConfiguration();
        configuration.setMapUnderscoreToCamelCase(true);
        configuration.addMapper(BizStoreMapper.class);
        configuration.addMapper(GroupbuyProductMapper.class);
        configuration.addMapper(GroupbuyProductStoreMapper.class);
        MybatisPlusInterceptor interceptor = new MybatisPlusInterceptor();
        interceptor.addInnerInterceptor(new PaginationInnerInterceptor(DbType.H2));
        MybatisSqlSessionFactoryBean factory = new MybatisSqlSessionFactoryBean();
        factory.setDataSource(dataSource);
        factory.setConfiguration(configuration);
        factory.setPlugins(interceptor);
        SqlSessionTemplate session = new SqlSessionTemplate(factory.getObject());
        StoreScopeGuard scope = mock(StoreScopeGuard.class);
        when(scope.allowedStoreIds()).thenReturn(List.of(1L, 3L, 4L, 5L));
        AdMerchantScoreReadService service = new AdMerchantScoreReadService(scope, mock(AdAlgorithmService.class),
                mock(AdWaterfallMapper.class), session.getMapper(BizStoreMapper.class), mock(BizMerchantGroupMapper.class),
                mock(GroupbuyDistrictMapper.class), mock(GroupbuyStoreCategoryMapper.class),
                session.getMapper(GroupbuyProductMapper.class), session.getMapper(GroupbuyProductStoreMapper.class));

        var first = service.objects("flashBee", 2, 1, 1);
        assertThat(first.getTotal()).isEqualTo(2);
        assertThat(first.getRecords()).extracting(AdMerchantScoreReadService.ScoreObject::code).containsExactly("P1");
        assertThat(first.getRecords().get(0).stores()).extracting(AdMerchantScoreReadService.StoreRef::code).containsExactly("S1");
        var second = service.objects("flashBee", 2, 2, 1);
        assertThat(second.getRecords()).extracting(AdMerchantScoreReadService.ScoreObject::code).containsExactly("P4");
        when(scope.allowedStoreIds()).thenReturn(null);
        var unrestricted = service.objects("flashBee", 2, 1, 10);
        assertThat(unrestricted.getTotal()).isEqualTo(3);
        assertThat(unrestricted.getRecords().get(0).stores()).extracting(AdMerchantScoreReadService.StoreRef::code).containsExactly("S1", "S2");
    }

    @Test
    void menuGuardAndEmptyScopeApplyToEveryResource() throws Exception {
        for (String endpoint : List.of("algorithms", "waterfalls", "objects")) {
            RequirePermission permission = AdMerchantScoreController.class
                    .getMethod(endpoint, String.class, Integer.class, long.class, long.class).getAnnotation(RequirePermission.class);
            assertThat(permission.menu()).isEqualTo("merchant-score-insight");
            assertThat(permission.anyOf()).isEmpty();
        }
        StoreScopeGuard scope = mock(StoreScopeGuard.class);
        when(scope.allowedStoreIds()).thenReturn(List.of());
        AdAlgorithmService algorithms = mock(AdAlgorithmService.class);
        BizStoreMapper stores = mock(BizStoreMapper.class);
        GroupbuyProductMapper products = mock(GroupbuyProductMapper.class);
        AdWaterfallMapper waterfalls = mock(AdWaterfallMapper.class);
        AdMerchantScoreReadService service = new AdMerchantScoreReadService(scope, algorithms, waterfalls, stores,
                mock(BizMerchantGroupMapper.class), mock(GroupbuyDistrictMapper.class), mock(GroupbuyStoreCategoryMapper.class),
                products, mock(GroupbuyProductStoreMapper.class));
        assertThat(service.algorithms("flashBee", 2, 1, 10).getTotal()).isZero();
        assertThat(service.waterfalls("flashBee", 2, 1, 10).getTotal()).isZero();
        assertThat(service.objects("flashBee", 1, 1, 10).getTotal()).isZero();
        assertThat(service.objects("flashBee", 2, 1, 10).getTotal()).isZero();
        assertThatThrownBy(() -> service.objects("flashBee", 2, 1, 201)).isInstanceOf(BusinessException.class);
        // 缺参与越界由服务层给出业务码，不落成通用异常（避免客户端参数错误被记成 5xx）。
        assertThatThrownBy(() -> service.objects(null, 2, 1, 10)).isInstanceOf(BusinessException.class);
        assertThatThrownBy(() -> service.objects("flashBee", 0, 1, 10)).isInstanceOf(BusinessException.class);
        verifyNoInteractions(products, stores, algorithms, waterfalls);
    }

    @Test
    void algorithmProjectionUsesExplicitBusinessAndTargetAndOmitsUnrelatedConfiguration() {
        StoreScopeGuard scope = mock(StoreScopeGuard.class);
        when(scope.allowedStoreIds()).thenReturn(null);
        AdAlgorithmService algorithms = mock(AdAlgorithmService.class);
        AdAlgorithmVO row = new AdAlgorithmVO();
        row.setAlgoCode("GB-P1");
        row.setBrand("flashBee");
        row.setParams("""
                {"schemaVersion":1,"targetType":2,"revision":5,"applicableBusinessTypes":[2],
                 "scoring":{"rules":[{"id":"GB_P_COM_01","name":"活動加分","status":1,"score":42}]}}
                """);
        when(algorithms.query(any(AdAlgorithmQuery.class))).thenAnswer(call -> {
            AdAlgorithmQuery query = call.getArgument(0);
            assertThat(query.getBusinessType()).isEqualTo(2);
            assertThat(query.getTargetType()).isEqualTo(2);
            assertThat(query.getAlgoType()).isEqualTo(7);
            assertThat(query.getBrand()).isEqualTo("flashBee");
            return new PageResult<>(List.of(row), 1L);
        });
        AdMerchantScoreReadService service = new AdMerchantScoreReadService(scope, algorithms, null, null, null, null, null, null, null);
        var algorithm = service.algorithms("flashBee", 2, 1, 10).getRecords().get(0);
        assertThat(algorithm.revision()).isEqualTo(5);
        assertThat(algorithm.rules()).containsExactly(new AdMerchantScoreReadService.Rule("GB_P_COM_01", "活動加分", 1));
    }

    /** 只在 H2 测试环境模拟 MySQL 的逗号分隔匹配。 */
    public static int findInSet(String value, String list) {
        return list == null ? 0 : Arrays.asList(list.split(",", -1)).indexOf(value) + 1;
    }
}
