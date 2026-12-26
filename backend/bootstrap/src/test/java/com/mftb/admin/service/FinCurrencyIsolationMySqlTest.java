/* Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属专有软件组成部分，完整许可见仓库根目录 LICENSE。 */
package com.mftb.admin.service;

import com.baomidou.mybatisplus.core.MybatisConfiguration;
import com.baomidou.mybatisplus.extension.spring.MybatisSqlSessionFactoryBean;
import com.mftb.admin.common.BusinessException;
import com.mftb.admin.entity.SysUser;
import com.mftb.admin.mapper.BizGiftRecordMapper;
import com.mftb.admin.mapper.BizMerchantGroupMapper;
import com.mftb.admin.mapper.FinAccountMapper;
import com.mftb.admin.mapper.FinApprovalMapper;
import com.mftb.admin.mapper.FinBatchMapper;
import com.mftb.admin.mapper.FinDebtBillMapper;
import com.mftb.admin.mapper.FinDebtRepaymentMapper;
import com.mftb.admin.mapper.FinDetailMapper;
import com.mftb.admin.mapper.FinRiskConfigMapper;
import com.mftb.admin.mapper.OaRequestMapper;
import com.mftb.admin.mapper.WorkflowConfigMapper;
import com.mftb.admin.service.impl.FinAccountServiceImpl;
import com.mftb.admin.service.impl.FinApprovalServiceImpl;
import com.mftb.admin.service.impl.FinWriteChainServiceImpl;
import com.mftb.admin.service.support.BillingException;
import com.mftb.admin.util.BizSeqService;
import com.mftb.admin.util.OperatorResolver;
import com.zaxxer.hikari.HikariConfig;
import com.zaxxer.hikari.HikariDataSource;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.mybatis.spring.SqlSessionTemplate;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

/** 真实生产 Mapper/服务 + 专用 MySQL；只写 UUID 合成数据，不启动完整应用，不执行 DDL。 */
@EnabledIfEnvironmentVariable(named = "BILLING_TEST_DB_URL", matches = ".+")
class FinCurrencyIsolationMySqlTest {
    private final String group = "BCI" + UUID.randomUUID().toString().replace("-", "").substring(0, 16);
    private final String otherGroup = group + "B";
    private HikariDataSource pool;
    private JdbcTemplate jdbc;
    private TransactionTemplate tx;
    private SqlSessionTemplate sessions;
    private FinAccountServiceImpl accounts;
    private final OperatorResolver operator = mock(OperatorResolver.class);
    private final DataScopeService scope = mock(DataScopeService.class);
    private final BizSeqService sequence = mock(BizSeqService.class);

    @BeforeEach
    void setUp() throws Exception {
        String url = System.getenv("BILLING_TEST_DB_URL");
        assertTrue(url.startsWith("jdbc:mysql://mysql6.sqlpub.com:3311/fengsong_test?"), "只允许已授权专用库");
        assertTrue(url.contains("sslMode=REQUIRED") || url.contains("sslMode=VERIFY_CA") || url.contains("sslMode=VERIFY_IDENTITY"));
        HikariConfig config = new HikariConfig();
        config.setJdbcUrl(url);
        config.setUsername(System.getenv("BILLING_TEST_DB_USERNAME"));
        config.setPassword(System.getenv("BILLING_TEST_DB_PASSWORD"));
        config.setMaximumPoolSize(3);
        config.setMinimumIdle(0);
        config.setConnectionTimeout(15000);
        pool = new HikariDataSource(config);
        jdbc = new JdbcTemplate(pool);
        assertEquals("fengsong_test", jdbc.queryForObject("SELECT DATABASE()", String.class));
        assertEquals("legacy_mop", jdbc.queryForObject("SELECT config_value FROM sys_config WHERE config_key='commerce.money_mode'", String.class));
        MybatisConfiguration cfg = new MybatisConfiguration();
        cfg.setMapUnderscoreToCamelCase(true);
        cfg.addMapper(FinAccountMapper.class);
        cfg.addMapper(FinBatchMapper.class);
        cfg.addMapper(FinDetailMapper.class);
        cfg.addMapper(FinDebtBillMapper.class);
        cfg.addMapper(FinDebtRepaymentMapper.class);
        cfg.addMapper(FinApprovalMapper.class);
        cfg.addMapper(FinRiskConfigMapper.class);
        MybatisSqlSessionFactoryBean factory = new MybatisSqlSessionFactoryBean();
        factory.setDataSource(pool);
        factory.setConfiguration(cfg);
        sessions = new SqlSessionTemplate(factory.getObject());
        tx = new TransactionTemplate(new DataSourceTransactionManager(pool));
        when(operator.currentOperatorName()).thenReturn("billing-isolated-test");
        when(scope.resolveAuthorizedGroupCodes()).thenReturn(java.util.Set.of(group,otherGroup));
        AtomicInteger count = new AtomicInteger();
        when(sequence.next(anyString())).thenAnswer(call -> group + count.incrementAndGet());
        accounts = new FinAccountServiceImpl(sessions.getMapper(FinAccountMapper.class), mock(BizMerchantGroupMapper.class),
                operator, scope, mock(PermissionService.class));
    }

    @AfterEach
    void cleanUp() {
        if (jdbc != null) {
            // 仅清理本例 UUID 指定数据；不得清空整表或触碰既有账本。
            jdbc.update("DELETE FROM biz_fin_detail WHERE group_code IN (?,?)", group, otherGroup);
            jdbc.update("DELETE FROM biz_fin_batch WHERE group_code IN (?,?)", group, otherGroup);
            jdbc.update("DELETE FROM biz_fin_approval WHERE group_code=?", group);
            jdbc.update("DELETE FROM biz_fin_risk_config WHERE group_code IN (?,?)", group, otherGroup);
            jdbc.update("DELETE FROM biz_fin_account WHERE group_code IN (?,?)", group, otherGroup);
        }
        if (pool != null) pool.close();
    }

    private <T> List<T> concurrent(Callable<T> action) throws Exception {
        var executor = Executors.newFixedThreadPool(2);
        CountDownLatch ready = new CountDownLatch(2);
        CountDownLatch start = new CountDownLatch(1);
        Callable<T> task = () -> {
            ready.countDown();
            assertTrue(start.await(15, TimeUnit.SECONDS));
            return action.call();
        };
        try {
            var first = executor.submit(task);
            var second = executor.submit(task);
            assertTrue(ready.await(15, TimeUnit.SECONDS));
            start.countDown();
            return List.of(first.get(60, TimeUnit.SECONDS), second.get(60, TimeUnit.SECONDS));
        } finally {
            start.countDown();
            executor.shutdownNow();
            assertTrue(executor.awaitTermination(30, TimeUnit.SECONDS));
        }
    }

    private void wallet(String brand, String balance) {
        jdbc.update("INSERT INTO biz_fin_account(group_code,group_name,brand,currency_code,virtual_balance,actual_balance,status,deleted) VALUES(?,?,?,'MOP',?,?,'normal',0)",
                group, group, brand, new BigDecimal(balance), new BigDecimal(balance));
    }

    private BigDecimal balance(String brand) {
        return jdbc.queryForObject("SELECT virtual_balance FROM biz_fin_account WHERE group_code=? AND brand=? AND currency_code='MOP'", BigDecimal.class, group, brand);
    }

    @Test
    void readBalanceDoesNotCreateWalletAndUnknownCurrencyIsRejected() {
        var result = accounts.getBalance(group, "mFood", "MOP");
        assertFalse(result.isExists());
        assertEquals("0.00", result.getMoney().amounts().get("virtualBalance"));
        assertEquals(0, jdbc.queryForObject("SELECT COUNT(*) FROM biz_fin_account WHERE group_code=?", Integer.class, group));
        assertThrows(BillingException.class, () -> accounts.getBalance(group, "mFood", "ZZZ"));
    }

    @Test
    void simultaneousFirstOpeningReturnsOneWalletWithoutResettingBalance() throws Exception {
        var ids = concurrent(() -> tx.execute(status -> accounts.getOrCreate(group, group, "mFood", "MOP").getId()));
        assertEquals(ids.get(0), ids.get(1));
        assertEquals(1, jdbc.queryForObject("SELECT COUNT(*) FROM biz_fin_account WHERE group_code=? AND brand='mFood'", Integer.class, group));
        tx.executeWithoutResult(status -> accounts.changeBalance(group, "mFood", "MOP", new BigDecimal("7.25"), null));
        tx.executeWithoutResult(status -> accounts.getOrCreate(group, group, "mFood", "MOP"));
        assertEquals(new BigDecimal("7.25"), balance("mFood"));
    }

    @Test
    void simultaneousDebitsKeepBothChangesAndOtherBrandUntouched() throws Exception {
        wallet("mFood", "100.00");
        wallet("flashBee", "55.00");
        concurrent(() -> tx.execute(status -> {
            accounts.changeBalance(group, "mFood", "MOP", new BigDecimal("-10.00"), null);
            return true;
        }));
        assertEquals(new BigDecimal("80.00"), balance("mFood"));
        assertEquals(new BigDecimal("55.00"), balance("flashBee"));
    }

    @Test
    void simultaneousOverspendingAllowsOnlyOneDebit() throws Exception {
        wallet("mFood", "100.00");
        var results = concurrent(() -> {
            try {
                return tx.execute(status -> {
                    accounts.changeBalance(group, "mFood", "MOP", new BigDecimal("-60.00"), null);
                    return true;
                });
            } catch (BusinessException expected) {
                assertTrue(expected.getMessage().contains("餘額不足"));
                return false;
            }
        });
        assertEquals(1L, results.stream().filter(Boolean::booleanValue).count());
        assertEquals(new BigDecimal("40.00"), balance("mFood"));
    }

    private void batch(String suffix, String owner, String brand, String currency, String territory, String virtual, String actual, int offset) {
        jdbc.update("INSERT INTO biz_fin_batch(batch_no,group_code,group_name,brand,currency_code,billing_territory_code,virtual_amount,actual_amount,batch_type,trade_time,deleted) VALUES(?,?,?,?,?,?,?,?, 'recharge',?,0)",
                group + suffix, owner, owner, brand, currency, territory, new BigDecimal(virtual), new BigDecimal(actual), LocalDateTime.now().minusDays(10).plusHours(offset));
    }

    @Test
    void fifoAndRefundUseOnlyOriginalGroupBrandCurrencyAndActualRatio() {
        wallet("mFood", "100.00");
        wallet("flashBee", "55.00");
        batch("A", group, "mFood", "MOP", "MO", "20.00", "10.00", 1);
        batch("B", group, "mFood", "MOP", "MO", "30.00", "6.00", 2);
        batch("C", group, "mFood", "CNY", "CN", "999.00", "999.00", 0);
        batch("D", group, "flashBee", "MOP", "MO", "999.00", "999.00", 0);
        batch("E", otherGroup, "mFood", "MOP", "MO", "999.00", "999.00", 0);
        var writer = new FinWriteChainServiceImpl(sessions.getMapper(FinBatchMapper.class), sessions.getMapper(FinDetailMapper.class),
                sessions.getMapper(FinDebtBillMapper.class), sessions.getMapper(FinDebtRepaymentMapper.class), accounts,
                mock(FinRiskService.class), sequence, new BillingMetadataService(jdbc));
        tx.executeWithoutResult(status -> writer.writeAdConsume(group, group, "mFood", "MOP", "MO", null, null, "外賣",
                new BigDecimal("35.00"), "测试消费", null, "测试消费", group, LocalDateTime.now()));
        assertEquals(new BigDecimal("65.00"), balance("mFood"));
        assertEquals(new BigDecimal("87.00"), jdbc.queryForObject("SELECT actual_balance FROM biz_fin_account WHERE group_code=? AND brand='mFood'", BigDecimal.class, group));
        assertEquals(List.of(group + "A", group + "B"), jdbc.queryForList("SELECT batch_no FROM biz_fin_detail WHERE group_code=? AND virtual_change<0 ORDER BY id", String.class, group));
        tx.executeWithoutResult(status -> writer.writeAdRefund(group, group, "mFood", "MOP", "MO", null, null, "外賣",
                new BigDecimal("35.00"), "测试退款", null, "测试退款", group, LocalDateTime.now()));
        assertEquals(new BigDecimal("100.00"), balance("mFood"));
        assertEquals(new BigDecimal("100.00"), jdbc.queryForObject("SELECT actual_balance FROM biz_fin_account WHERE group_code=? AND brand='mFood'", BigDecimal.class, group));
        assertEquals(new BigDecimal("55.00"), balance("flashBee"));
        assertEquals(0, jdbc.queryForObject("SELECT COUNT(*) FROM biz_fin_detail WHERE group_code=? AND (currency_code<>'MOP' OR brand<>'mFood')", Integer.class, group));
    }

    @Test
    void riskQueryUsesCurrencyJoinAndAuthorizedGroupsWithoutCreatingAnotherWallet() {
        wallet("mFood","100.00");
        jdbc.update("UPDATE biz_fin_account SET status='frozen' WHERE group_code=? AND brand='mFood' AND currency_code='MOP'",group);
        for (String owner : List.of(group,otherGroup)) {
            jdbc.update("INSERT INTO biz_fin_risk_config(group_code,group_name,brand,currency_code,release_mode,status,deleted) VALUES(?,?,'mFood','CNY','repay','enabled',0)",owner,owner);
        }
        var mapper = sessions.getMapper(FinRiskConfigMapper.class);
        assertEquals(1,mapper.countRiskCurrency(null,null,"mFood",null,null,null,null,null,java.util.Set.of(group),"CNY"));
        var rows = mapper.selectRiskCurrencyPage(null,null,"mFood",null,null,null,null,null,java.util.Set.of(group),"CNY",0,10);
        assertEquals(1,rows.size());
        assertEquals(group,rows.get(0).getGroupId());
        assertEquals("CNY",rows.get(0).getCurrencyCode());
        assertEquals("normal",rows.get(0).getAccountStatus(),"MOP 冻结状态不能污染不存在的 CNY 钱包");
        assertEquals(0,mapper.countRiskCurrency(null,null,"mFood",null,null,null,null,null,java.util.Set.of(group),"MOP"));
        assertEquals(1,jdbc.queryForObject("SELECT COUNT(*) FROM biz_fin_account WHERE group_code=?",Integer.class,group));
    }

    @Test
    void simultaneousSameNodeApprovalAdvancesOneNodeOnly() throws Exception {
        jdbc.update("INSERT INTO biz_fin_approval(flow_no,approval_type,group_code,group_name,brand,currency_code,billing_territory_code,biz_approve_status,ops_approve_status,fin_approve_status,flow_status,deleted) VALUES(?,'recharge',?,?,'mFood','MOP','MO','pending','pending','pending','pending',0)", group, group, group);
        var user = new SysUser();
        user.setId(991122334L);
        when(operator.currentUser()).thenReturn(user);
        when(operator.isAdmin(user)).thenReturn(true);
        when(operator.operatorSignature(user)).thenReturn("billing-isolated-test");
        var writer = mock(FinWriteChainService.class);
        var service = new FinApprovalServiceImpl(sessions.getMapper(FinApprovalMapper.class), scope, mock(PermissionService.class),
                sessions.getMapper(FinDebtBillMapper.class), mock(BizGiftRecordMapper.class), mock(WorkflowConfigMapper.class),
                mock(OaRequestMapper.class), accounts, writer, mock(FinRiskService.class), sequence, operator,
                mock(WorkflowConfigService.class), mock(ApproverResolverService.class),
                mock(com.mftb.admin.service.support.GiftApprovalSupport.class));
        var results = concurrent(() -> {
            try {
                return tx.execute(status -> { service.approve(group, 0L, "biz"); return true; });
            } catch (BillingException conflict) {
                assertEquals(409, conflict.status());
                assertEquals("APPROVAL_NODE_CHANGED", conflict.reason());
                return false;
            }
        });
        assertEquals(1L, results.stream().filter(Boolean::booleanValue).count());
        assertEquals("approved", jdbc.queryForObject("SELECT biz_approve_status FROM biz_fin_approval WHERE flow_no=?", String.class, group));
        assertEquals("pending", jdbc.queryForObject("SELECT ops_approve_status FROM biz_fin_approval WHERE flow_no=?", String.class, group));
        assertEquals("pending", jdbc.queryForObject("SELECT fin_approve_status FROM biz_fin_approval WHERE flow_no=?", String.class, group));
        verifyNoInteractions(writer);
    }
}
