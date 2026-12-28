/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」后端服务的组成部分，属专有代码。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.service;

import com.baomidou.mybatisplus.core.MybatisConfiguration;
import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.core.metadata.TableInfoHelper;
import com.mftb.admin.common.BusinessException;
import com.mftb.admin.dto.GiftApplyVO;
import com.mftb.admin.dto.GiftRecordRequest;
import com.mftb.admin.entity.BizGiftRecord;
import com.mftb.admin.entity.BizMerchantGroup;
import com.mftb.admin.entity.BizStore;
import com.mftb.admin.entity.FinApproval;
import com.mftb.admin.mapper.BizGiftConsumeMapper;
import com.mftb.admin.mapper.BizGiftRecordMapper;
import com.mftb.admin.mapper.BizMerchantGroupMapper;
import com.mftb.admin.mapper.BizStoreMapper;
import com.mftb.admin.mapper.FinApprovalMapper;
import com.mftb.admin.mapper.OaRequestMapper;
import com.mftb.admin.mapper.WorkflowConfigMapper;
import com.mftb.admin.security.StoreScopeGuard;
import com.mftb.admin.service.impl.FinApprovalServiceImpl;
import com.mftb.admin.service.impl.GiftServiceImpl;
import com.mftb.admin.service.support.GiftApprovalSupport;
import com.mftb.admin.util.BizSeqService;
import com.mftb.admin.util.JsonUtils;
import com.mftb.admin.util.OperatorResolver;
import org.apache.ibatis.builder.MapperBuilderAssistant;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

import java.time.LocalDateTime;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * 赠送申请「提交走后端流程 + 通过后才落额度」的契约。
 * <p>钉住三件在生产上出过事的事实：
 * <ol>
 *   <li>流程的 group_code 必须是集团业务编码——写集团主键会让节点审批人在审批中心永远看不到流程；</li>
 *   <li>提交阶段绝不写赠送记录——可用额度只看 status/remaining/expire，不看审批状态；</li>
 *   <li>额度只在最后一个节点通过时入账，且同一流程不会入账两次。</li>
 * </ol>
 */
class GiftApprovalFlowTest {

    private static final long GROUP_ID = 7L;
    private static final String GROUP_CODE = "JT000007";
    private static final long STORE_ID = 31L;
    private static final String FLOW_NO = "ZS202612250000";

    private BizGiftRecordMapper giftRecordMapper;
    private BizMerchantGroupMapper groupMapper;
    private BizStoreMapper storeMapper;
    private SysConfigService sysConfigService;
    private WorkflowConfigService workflowConfigService;
    private StoreScopeGuard storeScopeGuard;
    private GiftApprovalSupport giftApprovalSupport;
    private FinApprovalService finApprovalService;
    private GiftServiceImpl giftService;

    /** LambdaQueryWrapper 依赖实体 lambda 缓存；单测无 Spring 容器，需手动初始化表信息 */
    @BeforeAll
    static void initTableInfo() {
        MapperBuilderAssistant assistant = new MapperBuilderAssistant(new MybatisConfiguration(), "");
        TableInfoHelper.initTableInfo(assistant, BizGiftRecord.class);
    }

    @BeforeEach
    void setUp() {
        giftRecordMapper = mock(BizGiftRecordMapper.class);
        groupMapper = mock(BizMerchantGroupMapper.class);
        storeMapper = mock(BizStoreMapper.class);
        sysConfigService = mock(SysConfigService.class);
        workflowConfigService = mock(WorkflowConfigService.class);
        storeScopeGuard = mock(StoreScopeGuard.class);
        giftApprovalSupport = mock(GiftApprovalSupport.class);
        finApprovalService = mock(FinApprovalService.class);
        giftService = new GiftServiceImpl(giftRecordMapper, mock(BizGiftConsumeMapper.class), groupMapper,
                storeMapper, mock(OperatorResolver.class), workflowConfigService, sysConfigService,
                storeScopeGuard, giftApprovalSupport, finApprovalService);

        BizMerchantGroup group = new BizMerchantGroup();
        group.setId(GROUP_ID);
        group.setGroupCode(GROUP_CODE);
        group.setGroupName("亞述集團");
        when(groupMapper.selectById(GROUP_ID)).thenReturn(group);

        BizStore store = new BizStore();
        store.setId(STORE_ID);
        store.setGroupId(GROUP_ID);
        store.setStoreCode("MD000031");
        store.setStoreName("澳門總店");
        store.setBrand("mFood");
        when(storeMapper.selectById(STORE_ID)).thenReturn(store);

        when(giftApprovalSupport.buildExtra(any(), any(), any())).thenReturn(new LinkedHashMap<>());
        when(giftApprovalSupport.commandFromRequest(any(), any()))
                .thenReturn(new GiftApprovalSupport.Command(GROUP_ID, STORE_ID, "mFood", "new_store",
                        com.mftb.admin.service.support.GiftBusiness.DELIVERY,
                        10, 90, "新店支持", List.of(), null, "張三(MF00002)", LocalDateTime.now()));
    }

    private GiftRecordRequest request(String adType, int giftDays) {
        GiftRecordRequest request = new GiftRecordRequest();
        request.setGroupId(GROUP_ID);
        request.setStoreId(STORE_ID);
        request.setBrand("mFood");
        request.setAdType(adType);
        request.setGiftDays(giftDays);
        request.setValidDays(90);
        request.setReason("新店支持");
        request.setCredentials(List.of());
        return request;
    }

    /* ==================== 提交：走后端流程，不落额度 ==================== */

    @Test
    @DisplayName("需审批时只建流程：group_code 写集团业务编码，且不产生赠送记录")
    void applyCreatesFlowWithGroupCodeNotPrimaryKey() {
        when(sysConfigService.getConfigValueCached("gift_approval_new_store")).thenReturn("true");
        when(finApprovalService.submitApprovalFlow(eq("gift"), anyString(), anyString(), anyString(), any()))
                .thenReturn(FLOW_NO);

        GiftApplyVO result = giftService.apply(request("new_store", 10));

        assertTrue(result.isNeedApproval(), "审批启用时必须返回需审批，界面才不会再提示「已直接到账」");
        assertEquals(FLOW_NO, result.getFlowNo());
        ArgumentCaptor<String> groupCode = ArgumentCaptor.captor();
        verify(finApprovalService).submitApprovalFlow(eq("gift"), groupCode.capture(), eq("亞述集團"),
                eq("mFood"), any());
        // 历史缺陷就是把 GROUP_ID 写成 "7"，数据范围过滤后除超管外无人可见
        assertEquals(GROUP_CODE, groupCode.getValue());
        verify(giftRecordMapper, never()).insert(any(BizGiftRecord.class));
        verify(giftApprovalSupport, never()).insertApproved(any());
    }

    @Test
    @DisplayName("规则未落库时回落流程配置全局开关（默认仍需审批）")
    void applyFallsBackToWorkflowSwitch() {
        when(sysConfigService.getConfigValueCached("gift_approval_new_store")).thenReturn(null);
        when(workflowConfigService.isApprovalEnabled("gift")).thenReturn(true);
        when(finApprovalService.submitApprovalFlow(any(), any(), any(), any(), any())).thenReturn(FLOW_NO);

        assertTrue(giftService.apply(request("new_store", 10)).isNeedApproval());
    }

    @Test
    @DisplayName("审批停用时直接入账，不再留下装饰性的审批流程")
    void applyWritesRecordWhenApprovalDisabled() {
        when(sysConfigService.getConfigValueCached("gift_approval_new_store")).thenReturn("false");
        BizGiftRecord inserted = new BizGiftRecord();
        inserted.setId(88L);
        inserted.setGiftId("XDZS202612250000");
        when(giftApprovalSupport.insertApproved(any())).thenReturn(inserted);

        GiftApplyVO result = giftService.apply(request("new_store", 10));

        assertFalse(result.isNeedApproval());
        assertEquals("XDZS202612250000", result.getGiftId());
        assertEquals(88L, result.getRecordId());
        verify(finApprovalService, never()).submitApprovalFlow(any(), any(), any(), any(), any());
    }

    @Test
    @DisplayName("未知广告类型在建流程之前就被拒绝（否则会留下永远入不了账的流程）")
    void applyRejectsUnknownAdTypeBeforeCreatingFlow() {
        when(sysConfigService.getConfigValueCached(anyString())).thenReturn("true");

        assertThrows(BusinessException.class, () -> giftService.apply(request("unknown_type", 10)));

        verify(finApprovalService, never()).submitApprovalFlow(any(), any(), any(), any(), any());
    }

    @Test
    @DisplayName("门店不属于所选集团时拒绝提交")
    void applyRejectsStoreOutsideGroup() {
        BizStore foreign = new BizStore();
        foreign.setId(99L);
        foreign.setGroupId(123L);
        foreign.setBrand("mFood");
        when(storeMapper.selectById(99L)).thenReturn(foreign);
        GiftRecordRequest request = request("new_store", 10);
        request.setStoreId(99L);

        assertThrows(BusinessException.class, () -> giftService.apply(request));

        verify(finApprovalService, never()).submitApprovalFlow(any(), any(), any(), any(), any());
    }

    @Test
    @DisplayName("赠送数量超过规则上限时后端重验拦截（前端 max 只是 UX）")
    void applyRejectsQuantityOverRuleLimit() {
        when(sysConfigService.getConfigValueCached("gift_approval_new_store")).thenReturn("true");
        when(sysConfigService.getConfigValueCached("gift_limit_new_store")).thenReturn("30");

        BusinessException error = assertThrows(BusinessException.class,
                () -> giftService.apply(request("new_store", 40)));

        assertTrue(error.getMessage().contains("30"), error.getMessage());
        verify(finApprovalService, never()).submitApprovalFlow(any(), any(), any(), any(), any());
    }

    @Test
    @DisplayName("提交时收敛集团与门店两级数据范围")
    void applyEnforcesDataScope() {
        org.mockito.Mockito.doThrow(new BusinessException(403, "無權操作其它集團的數據"))
                .when(storeScopeGuard).assertGroupAllowed(GROUP_CODE);

        assertThrows(BusinessException.class, () -> giftService.apply(request("new_store", 10)));

        verify(storeScopeGuard).assertGroupAllowed(GROUP_CODE);
        verify(finApprovalService, never()).submitApprovalFlow(any(), any(), any(), any(), any());
    }

    /* ==================== 直接入账端点不得绕过审批 ==================== */

    @Test
    @DisplayName("审批启用时 POST /gifts 被拒绝：否则绕开审批即可拿到额度")
    void directEndpointRefusesWhenApprovalRequired() {
        when(sysConfigService.getConfigValueCached("gift_approval_new_store")).thenReturn("true");

        assertThrows(BusinessException.class, () -> giftService.createRecord(request("new_store", 10)));

        verify(giftApprovalSupport, never()).insertApproved(any());
    }

    @Test
    @DisplayName("规则值非法时不猜：回落全局开关")
    void invalidRuleValueFallsBackToWorkflowSwitch() {
        when(sysConfigService.getConfigValueCached("gift_approval_new_store")).thenReturn("yes");
        when(workflowConfigService.isApprovalEnabled("gift")).thenReturn(true);
        when(finApprovalService.submitApprovalFlow(any(), any(), any(), any(), any())).thenReturn(FLOW_NO);

        assertTrue(giftService.apply(request("new_store", 10)).isNeedApproval());
    }

    /* ==================== 通过后入账 ==================== */

    private final OperatorResolver approvalOperator = mock(OperatorResolver.class);
    private final BizSeqService approvalSequence = mock(BizSeqService.class);
    private FinApprovalMapper approvalMapper;

    private FinApprovalServiceImpl approvalService(BizGiftRecordMapper records, GiftApprovalSupport support) {
        com.mftb.admin.entity.SysUser admin = new com.mftb.admin.entity.SysUser();
        admin.setId(1L);
        when(approvalOperator.currentUser()).thenReturn(admin);
        when(approvalOperator.isAdmin(admin)).thenReturn(true);
        when(approvalOperator.operatorSignature(admin)).thenReturn("系統管理員(MF00001)");
        when(approvalOperator.currentOperatorName()).thenReturn("MF00001");
        return new FinApprovalServiceImpl(approvalMapper, mock(DataScopeService.class),
                mock(PermissionService.class), mock(com.mftb.admin.mapper.FinDebtBillMapper.class), records,
                mock(WorkflowConfigMapper.class), mock(OaRequestMapper.class), mock(FinAccountService.class),
                mock(FinWriteChainService.class), mock(FinRiskService.class), mock(BizSeqService.class),
                approvalOperator, mock(WorkflowConfigService.class), mock(ApproverResolverService.class), support);
    }

    private FinApproval giftFlowAtFinalNode() {
        Map<String, Object> extra = new LinkedHashMap<>();
        extra.put(GiftApprovalSupport.KEY_GROUP_ID, GROUP_ID);
        extra.put(GiftApprovalSupport.KEY_STORE_ID, STORE_ID);
        extra.put(GiftApprovalSupport.KEY_BRAND, "mFood");
        extra.put(GiftApprovalSupport.KEY_AD_TYPE, "new_store");
        extra.put(GiftApprovalSupport.KEY_GIFT_DAYS, 10);
        extra.put(GiftApprovalSupport.KEY_VALID_DAYS, 90);
        extra.put(GiftApprovalSupport.KEY_REASON, "新店支持");
        FinApproval approval = new FinApproval();
        approval.setId(5L);
        approval.setFlowNo(FLOW_NO);
        approval.setApprovalType("gift");
        approval.setGroupCode(GROUP_CODE);
        approval.setBrand("mFood");
        approval.setApplicant("張三(MF00002)");
        approval.setApplyTime(LocalDateTime.now());
        approval.setBizApproveStatus("approved");
        approval.setOpsApproveStatus("approved");
        approval.setFinApproveStatus("pending");
        approval.setFlowStatus("pending");
        approval.setExtra(JsonUtils.toJson(extra));
        return approval;
    }

    @Test
    @DisplayName("末节点通过时按流程快照入账赠送额度")
    void finalApprovalMaterializesGiftRecord() {
        approvalMapper = mock(FinApprovalMapper.class);
        FinApproval approval = giftFlowAtFinalNode();
        when(approvalMapper.selectOne(any())).thenReturn(approval);
        when(giftRecordMapper.selectCount(any())).thenReturn(0L);
        when(approvalSequence.next("gift_new_store")).thenReturn("XDZS202612250001");

        approvalService(giftRecordMapper, realSupport()).approve(FLOW_NO);

        ArgumentCaptor<BizGiftRecord> row = ArgumentCaptor.captor();
        verify(giftRecordMapper).insert(row.capture());
        BizGiftRecord record = row.getValue();
        assertEquals(FLOW_NO, record.getApprovalNo());
        assertEquals(2, record.getApprovalStatus(), "通过即已审批，不得再留「未审批」状态");
        assertEquals(10, record.getRemainingDays());
        assertEquals(0, record.getUsedDays());
        assertEquals("XDZS202612250001", record.getGiftId());
        assertEquals(GROUP_ID, record.getGroupId());
        assertEquals(STORE_ID, record.getStoreId());
        assertEquals("approved", approval.getFlowStatus());
        verify(approvalMapper).updateById(approval);
    }

    /** 真实装配 + 假 mapper：入账的字段口径与校验正是这里要钉的东西，mock 掉等于什么都没测 */
    private GiftApprovalSupport realSupport() {
        when(approvalOperator.currentOperatorName()).thenReturn("MF00001");
        return new GiftApprovalSupport(giftRecordMapper, groupMapper, storeMapper, approvalSequence, approvalOperator);
    }

    @Test
    @DisplayName("存量流程已预写待审批记录时只改状态，不再新增一条额度")
    void finalApprovalReusesLegacyPendingRecord() {
        approvalMapper = mock(FinApprovalMapper.class);
        BizGiftRecordMapper records = mock(BizGiftRecordMapper.class);
        GiftApprovalSupport support = mock(GiftApprovalSupport.class);
        FinApproval approval = giftFlowAtFinalNode();
        BizGiftRecord legacy = new BizGiftRecord();
        legacy.setId(66L);
        legacy.setApprovalNo(FLOW_NO);
        legacy.setApprovalStatus(1);
        when(approvalMapper.selectOne(any())).thenReturn(approval);
        when(records.selectOne(any(LambdaQueryWrapper.class))).thenReturn(legacy);

        approvalService(records, support).approve(FLOW_NO);

        assertEquals(2, legacy.getApprovalStatus());
        verify(records).updateById(legacy);
        verify(support, never()).insertApproved(any());
        verify(support, never()).existsByApprovalNo(anyString());
    }

    @Test
    @DisplayName("已入账过的流程再次推进时不重复生成额度（并发漂移兜底）")
    void finalApprovalSkipsWhenAlreadyMaterialized() {
        approvalMapper = mock(FinApprovalMapper.class);
        BizGiftRecordMapper records = mock(BizGiftRecordMapper.class);
        GiftApprovalSupport support = mock(GiftApprovalSupport.class);
        when(approvalMapper.selectOne(any())).thenReturn(giftFlowAtFinalNode());
        when(records.selectOne(any(LambdaQueryWrapper.class))).thenReturn(null);
        when(support.existsByApprovalNo(FLOW_NO)).thenReturn(true);

        approvalService(records, support).approve(FLOW_NO);

        verify(support, never()).insertApproved(any());
    }

    /* ==================== 节点审批人判定 ==================== */

    @Test
    @DisplayName("被解析进当前节点的审批人即使没有 FIN_* 角色也能审批")
    void resolvedNodeApproverCanActWithoutFinanceRole() {
        approvalMapper = mock(FinApprovalMapper.class);
        GiftApprovalSupport support = mock(GiftApprovalSupport.class);
        OperatorResolver operator = mock(OperatorResolver.class);
        com.mftb.admin.entity.SysUser approver = new com.mftb.admin.entity.SysUser();
        approver.setId(200L);
        when(operator.currentUser()).thenReturn(approver);
        when(operator.isAdmin(approver)).thenReturn(false);
        when(operator.functionRoleCodes(approver)).thenReturn(java.util.Set.of());
        when(operator.operatorSignature(approver)).thenReturn("李四(MF00002)");
        when(operator.currentOperatorName()).thenReturn("MF00002");
        FinApproval approval = giftFlowAtFinalNode();
        // 流程配置把 MF00002 解析成第一个节点（業務主管）的审批人
        approval.setBizApproveStatus("pending");
        approval.setBizApprover("李四(MF00002)");
        approval.setApprovalNodes("[{\"nodeId\":\"n1\",\"nodeName\":\"業務主管審批\",\"approvalRule\":\"any\","
                + "\"approvers\":[{\"userId\":200,\"name\":\"李四(MF00002)\",\"status\":\"pending\"}]}]");
        when(approvalMapper.selectOne(any())).thenReturn(approval);
        FinApprovalServiceImpl service = new FinApprovalServiceImpl(approvalMapper, mock(DataScopeService.class),
                mock(PermissionService.class), mock(com.mftb.admin.mapper.FinDebtBillMapper.class),
                mock(BizGiftRecordMapper.class), mock(WorkflowConfigMapper.class), mock(OaRequestMapper.class),
                mock(FinAccountService.class), mock(FinWriteChainService.class), mock(FinRiskService.class),
                mock(BizSeqService.class), operator, mock(WorkflowConfigService.class),
                mock(ApproverResolverService.class), support);

        service.approve(FLOW_NO);

        assertEquals("approved", approval.getBizApproveStatus());
        assertEquals("李四(MF00002)", approval.getBizApprover());
    }

    @Test
    @DisplayName("只被配在后序节点的人不能提前审批当前节点")
    void laterNodeApproverCannotActOnCurrentNode() {
        approvalMapper = mock(FinApprovalMapper.class);
        OperatorResolver operator = mock(OperatorResolver.class);
        com.mftb.admin.entity.SysUser other = new com.mftb.admin.entity.SysUser();
        other.setId(300L);
        when(operator.currentUser()).thenReturn(other);
        when(operator.isAdmin(other)).thenReturn(false);
        when(operator.functionRoleCodes(other)).thenReturn(java.util.Set.of());
        FinApproval approval = giftFlowAtFinalNode();
        // 当前停在第一个节点（業務主管），而此人只被配在背后的节点上
        approval.setBizApproveStatus("pending");
        approval.setOpsApproveStatus("pending");
        approval.setFinApproveStatus("pending");
        approval.setBizApprover(null);
        approval.setApprovalNodes("[{\"nodeId\":\"n1\",\"nodeName\":\"業務主管審批\",\"approvalRule\":\"any\","
                + "\"approvers\":[{\"userId\":200,\"name\":\"李四(MF00002)\",\"status\":\"pending\"}]},"
                + "{\"nodeId\":\"n2\",\"nodeName\":\"財務主管審批\",\"approvalRule\":\"any\","
                + "\"approvers\":[{\"userId\":300,\"name\":\"王五(MF00003)\",\"status\":\"pending\"}]}]");
        when(approvalMapper.selectOne(any())).thenReturn(approval);
        FinApprovalServiceImpl service = new FinApprovalServiceImpl(approvalMapper, mock(DataScopeService.class),
                mock(PermissionService.class), mock(com.mftb.admin.mapper.FinDebtBillMapper.class),
                mock(BizGiftRecordMapper.class), mock(WorkflowConfigMapper.class), mock(OaRequestMapper.class),
                mock(FinAccountService.class), mock(FinWriteChainService.class), mock(FinRiskService.class),
                mock(BizSeqService.class), operator, mock(WorkflowConfigService.class),
                mock(ApproverResolverService.class), mock(GiftApprovalSupport.class));

        BusinessException error = assertThrows(BusinessException.class, () -> service.approve(FLOW_NO));

        assertTrue(error.getMessage().contains("業務主管審批"), error.getMessage());
        verify(approvalMapper, never()).updateById(any(FinApproval.class));
    }

    @Test
    @DisplayName("入账快照缺门店时拒绝静默生成额度：入账抛错回滚整个审批事务")
    void materializationFailureRollsBackApproval() {
        approvalMapper = mock(FinApprovalMapper.class);
        FinApproval broken = giftFlowAtFinalNode();
        Map<String, Object> extra = JsonUtils.parseMap(broken.getExtra());
        extra.remove(GiftApprovalSupport.KEY_STORE_ID);
        broken.setExtra(JsonUtils.toJson(extra));
        when(approvalMapper.selectOne(any())).thenReturn(broken);
        when(giftRecordMapper.selectCount(any())).thenReturn(0L);

        BusinessException error = assertThrows(BusinessException.class,
                () -> approvalService(giftRecordMapper, realSupport()).approve(FLOW_NO));

        assertTrue(error.getMessage().contains("門店"), error.getMessage());
        verify(giftRecordMapper, never()).insert(any(BizGiftRecord.class));
        // 注：单测里没有真实事务，saveNode 的 updateById 已经执行过；生产上 @Transactional
        // 会把这次写入整体回滚，流程停在 pending，所以断言只看「额度没落库」。
    }

    /** Command 的必填校验：storeId 缺失要在写库之前抛出 */
    @Test
    @DisplayName("入账命令缺少门店时直接抛错")
    void commandValidationRejectsMissingStore() {
        GiftApprovalSupport support = new GiftApprovalSupport(giftRecordMapper, groupMapper, storeMapper,
                mock(BizSeqService.class), mock(OperatorResolver.class));

        assertThrows(BusinessException.class, () -> support.insertApproved(
                new GiftApprovalSupport.Command(GROUP_ID, null, "mFood", "new_store",
                        com.mftb.admin.service.support.GiftBusiness.DELIVERY, 10, 90, "新店支持",
                        List.of(), FLOW_NO, "張三", LocalDateTime.now())));
        verify(giftRecordMapper, never()).insert(any(BizGiftRecord.class));
    }

    /** 静态口径自检：广告类型 → 编号规则 与 flowRuleKey 必须同步存在，否则流程号会撞财务链路 */
    @Test
    @DisplayName("赠送流程编号规则与广告类型编号规则互不覆盖")
    void giftFlowRuleKeyIsRegistered() {
        assertEquals("gift_approval", BizSeqService.flowRuleKey("gift"));
        assertEquals("gift_new_store", BizSeqService.giftRuleKey("new_store"));
        assertFalse(java.util.Objects.equals(BizSeqService.flowRuleKey("gift"), BizSeqService.giftRuleKey("new_store")));
    }

    /** 装配自检：extra 契约字段名与审批详情读取的 key 必须一致 */
    @Test
    @DisplayName("提交侧写入的 extra 覆盖详情展示所需字段")
    void extraCarriesEverythingDetailNeeds() {
        BizMerchantGroup group = new BizMerchantGroup();
        group.setId(GROUP_ID);
        group.setGroupCode(GROUP_CODE);
        group.setGroupName("亞述集團");
        BizStore store = new BizStore();
        store.setId(STORE_ID);
        store.setStoreCode("MD000031");
        store.setStoreName("澳門總店");
        GiftApprovalSupport support = new GiftApprovalSupport(giftRecordMapper, groupMapper, storeMapper,
                mock(BizSeqService.class), mock(OperatorResolver.class));

        Map<String, Object> extra = support.buildExtra(request("new_store", 10), group, store);

        for (String key : List.of("groupId", "groupCode", "groupName", "storeId", "storeCode", "storeName",
                "brand", "adType", "giftDays", "validDays", "reason", "remark", "credentials")) {
            assertTrue(extra.containsKey(key), "审批详情需要 extra." + key);
        }
        assertEquals(GROUP_CODE, extra.get("groupCode"));
        assertEquals("MD000031", extra.get("storeCode"));
        assertEquals(10, extra.get("giftDays"));
    }
}
