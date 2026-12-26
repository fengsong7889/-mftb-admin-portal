package com.mftb.admin.service.impl;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import com.mftb.admin.common.BusinessException;
import com.mftb.admin.service.FinReadAccess;
import com.mftb.admin.service.DataScopeService;
import com.mftb.admin.service.PermissionService;
import com.mftb.admin.common.ResultCode;
import com.mftb.admin.dto.ApproveResultVO;
import com.mftb.admin.dto.ApprovalNodeInstance;
import com.mftb.admin.dto.ApproverInstance;
import com.mftb.admin.dto.DeductApplyDTO;
import com.mftb.admin.dto.FinApprovalQuery;
import com.mftb.admin.dto.FinApprovalVO;
import com.mftb.admin.dto.MergeApplyDTO;
import com.mftb.admin.dto.PageResult;
import com.mftb.admin.dto.RechargeApplyDTO;
import com.mftb.admin.dto.StoreAmountDTO;
import com.mftb.admin.dto.TransferApplyDTO;
import com.mftb.admin.entity.BizGiftRecord;
import com.mftb.admin.entity.FinAccount;
import com.mftb.admin.entity.FinApproval;
import com.mftb.admin.entity.FinDebtBill;
import com.mftb.admin.entity.OaRequest;
import com.mftb.admin.entity.SysUser;
import com.mftb.admin.entity.WorkflowConfig;
import com.mftb.admin.mapper.BizGiftRecordMapper;
import com.mftb.admin.mapper.FinApprovalMapper;
import com.mftb.admin.mapper.FinDebtBillMapper;
import com.mftb.admin.mapper.OaRequestMapper;
import com.mftb.admin.mapper.WorkflowConfigMapper;
import com.mftb.admin.service.ApproverResolverService;
import com.mftb.admin.service.FinAccountService;
import com.mftb.admin.service.FinApprovalService;
import com.mftb.admin.service.FinRiskService;
import com.mftb.admin.service.FinWriteChainService;
import com.mftb.admin.service.WorkflowConfigService;
import com.mftb.admin.service.support.GiftApprovalSupport;
import com.mftb.admin.util.BizSeqService;
import com.mftb.admin.util.FinExtras;
import com.mftb.admin.util.JsonUtils;
import com.mftb.admin.util.OperatorResolver;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * 财务审批流程服务实现（审批流转口径移植 approvalStore.approveCurrentNode / rejectCurrentNode）
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class FinApprovalServiceImpl implements FinApprovalService {

    /** 流程状态 */
    private static final String FLOW_PENDING = "pending";
    private static final String FLOW_APPROVED = "approved";
    private static final String FLOW_REJECTED = "rejected";
    private static final String FLOW_CANCELLED = "cancelled";

    /** 审批停用时直接执行的标记（前端据此显示「未经审批」标识） */
    public static final String DIRECT_EXEC_MARKER = "DIRECT-EXEC";

    /** 审批节点名称（与前端审批中心/审批详情展示一致） */
    private static final String NODE_BIZ = "業務主管審批";
    private static final String NODE_OPS = "運營主管審批";
    private static final String NODE_FIN = "財務主管審批";

    /** 各节点所需功能角色编码 */
    private static final String ROLE_BIZ = "FIN_BIZ_APPROVER";
    private static final String ROLE_OPS = "FIN_OPS_APPROVER";
    private static final String ROLE_FIN = "FIN_FIN_APPROVER";

    /** 动态节点在 approval_nodes 数组中的位置（与建流程时 biz/ops/fin 三列的映射口径一致） */
    private static final int NODE_POS_BIZ = 0;
    private static final int NODE_POS_OPS = 1;
    private static final int NODE_POS_FIN = 2;

    private final FinApprovalMapper approvalMapper;
    private final DataScopeService dataScopeService;
    private final PermissionService permissionService;
    private final FinDebtBillMapper debtBillMapper;
    private final BizGiftRecordMapper giftRecordMapper;
    private final WorkflowConfigMapper workflowConfigMapper;
    private final OaRequestMapper oaRequestMapper;
    private final FinAccountService accountService;
    private final FinWriteChainService writeChainService;
    private final FinRiskService finRiskService;
    private final BizSeqService bizSeqService;
    private final OperatorResolver operatorResolver;
    private final WorkflowConfigService workflowConfigService;
    private final ApproverResolverService approverResolverService;
    private final GiftApprovalSupport giftApprovalSupport;

    /* ==================== 查询 ==================== */

    @Override
    public PageResult<FinApprovalVO> page(FinApprovalQuery query) {
        java.util.Set<String> groups = FinReadAccess.require("approval-center", operatorResolver, permissionService, dataScopeService);
        if (groups != null && groups.isEmpty()) return new PageResult<>(List.of(), 0L);
        LambdaQueryWrapper<FinApproval> wrapper = new LambdaQueryWrapper<>();
        wrapper.eq(FinApproval::getCurrencyCode, query.billingCurrency());
        FinReadAccess.constrain(wrapper, groups, FinApproval::getGroupCode, FinApproval::getApprovalType);
        if (StringUtils.hasText(query.getGroupId())) {
            wrapper.like(FinApproval::getGroupCode, query.getGroupId());
        }
        if (StringUtils.hasText(query.getGroupName())) {
            wrapper.like(FinApproval::getGroupName, query.getGroupName());
        }
        if (StringUtils.hasText(query.getBrand())) {
            wrapper.eq(FinApproval::getBrand, query.getBrand());
        }
        if (StringUtils.hasText(query.getFlowNo())) {
            wrapper.like(FinApproval::getFlowNo, query.getFlowNo());
        }
        if (StringUtils.hasText(query.getApprovalType())) {
            wrapper.eq(FinApproval::getApprovalType, query.getApprovalType());
        }
        if (StringUtils.hasText(query.getApplicant())) {
            wrapper.like(FinApproval::getApplicant, query.getApplicant());
        }
        if (StringUtils.hasText(query.getFlowStatus())) {
            wrapper.eq(FinApproval::getFlowStatus, query.getFlowStatus());
        }
        // 当前待审节点：仅审批中的流程按节点推进顺序（biz -> ops -> fin）定位
        if (StringUtils.hasText(query.getCurrentNode())) {
            wrapper.eq(FinApproval::getFlowStatus, FLOW_PENDING);
            switch (query.getCurrentNode()) {
                case "business" -> wrapper.eq(FinApproval::getBizApproveStatus, FLOW_PENDING);
                case "operation" -> wrapper.eq(FinApproval::getBizApproveStatus, FLOW_APPROVED)
                        .eq(FinApproval::getOpsApproveStatus, FLOW_PENDING);
                case "finance" -> wrapper.eq(FinApproval::getOpsApproveStatus, FLOW_APPROVED)
                        .eq(FinApproval::getFinApproveStatus, FLOW_PENDING);
                default -> { }
            }
        }
        // 审批人：三个节点任一命中
        if (StringUtils.hasText(query.getApprover())) {
            String approver = query.getApprover();
            wrapper.and(w -> w.like(FinApproval::getBizApprover, approver)
                    .or().like(FinApproval::getOpsApprover, approver)
                    .or().like(FinApproval::getFinApprover, approver));
        }
        if (query.applyFromTime() != null) {
            wrapper.ge(FinApproval::getApplyTime, query.applyFromTime());
        }
        if (query.applyToTime() != null) {
            wrapper.lt(FinApproval::getApplyTime, query.applyToTime());
        }
        wrapper.orderByDesc(FinApproval::getApplyTime).orderByDesc(FinApproval::getId);

        long p = PageResult.normalizePage(query.getPage());
        long sz = PageResult.normalizeSize(query.getSize());
        Page<FinApproval> result = approvalMapper.selectPage(new Page<>(p, sz), wrapper);
        List<FinApprovalVO> records = result.getRecords().stream().map(FinApprovalVO::from).toList();
        return new PageResult<>(records, result.getTotal());
    }

    @Override
    public FinApprovalVO detail(String flowNo) {
        java.util.Set<String> groups = FinReadAccess.require("approval-center", operatorResolver, permissionService, dataScopeService);
        if (groups != null && groups.isEmpty()) throw new BusinessException(404, "審批流程不存在或無權查看");
        LambdaQueryWrapper<FinApproval> wrapper = new LambdaQueryWrapper<FinApproval>().eq(FinApproval::getFlowNo, flowNo);
        FinReadAccess.constrain(wrapper, groups, FinApproval::getGroupCode, FinApproval::getApprovalType);
        FinApproval approval = approvalMapper.selectOne(wrapper);
        if (approval == null) throw new BusinessException(404, "審批流程不存在或無權查看");
        return FinApprovalVO.from(approval);
    }

    private static void attachBilling(Map<String,Object> extra,com.mftb.admin.dto.BillingTradeRequest request) {
        extra.put("currencyCode",request.billingCurrency());
        extra.put("territoryCode",request.billingTerritory());
        extra.put("billingContractV2",request.getResolvedContext()!=null);
    }
    private static void applyBilling(FinApproval approval,Map<String,Object> extra) {
        approval.setCurrencyCode(String.valueOf(extra.getOrDefault("currencyCode",com.mftb.admin.service.support.BillingMoney.LEGACY_MOP)));
        approval.setBillingTerritoryCode(String.valueOf(extra.getOrDefault("territoryCode","MO")));
    }
    private FinAccount findWallet(com.mftb.admin.dto.BillingTradeRequest request,String group,String brand) {
        return request.getResolvedContext()==null?accountService.find(group,brand):accountService.find(group,brand,request.billingCurrency());
    }
    private FinAccount requireWallet(com.mftb.admin.dto.BillingTradeRequest request,String group,String brand) {
        return request.getResolvedContext()==null?accountService.requireUsable(group,brand):accountService.requireUsable(group,brand,request.billingCurrency());
    }
    private FinAccount createWallet(com.mftb.admin.dto.BillingTradeRequest request,String group,String name,String brand) {
        return request.getResolvedContext()==null?accountService.getOrCreate(group,name,brand):accountService.getOrCreate(group,name,brand,request.billingCurrency());
    }

    /* ==================== 申请提交 ==================== */

    @Override
    @Transactional(rollbackFor = Exception.class)
    public String submitRecharge(RechargeApplyDTO request) {
        requireText(request.getGroupId(), "请选择充值集团");
        if (FinExtras.nonNull(request.getVirtualAmount()).compareTo(BigDecimal.ZERO) <= 0) {
            throw new BusinessException("虛擬賬戶充值金額必須大於 0");
        }
        // 首次充值自动建户，已冻结/已注销账户不允许充值（账户按集团+品牌隔离）
        FinAccount account = findWallet(request,request.getGroupId(),request.getBrand());
        if (account == null) {
            createWallet(request,request.getGroupId(),request.getGroupName(),request.getBrand());
        } else {
            requireWallet(request,request.getGroupId(),request.getBrand());
        }

        Map<String, Object> extra = new LinkedHashMap<>();
        attachBilling(extra,request);
        extra.put("businessType", request.getBusinessType());
        extra.put("businessChannelLabel", FinExtras.DASH);
        if (StringUtils.hasText(request.getBusinessChannelLabel())) {
            extra.put("businessChannelLabel", request.getBusinessChannelLabel());
        }
        boolean isActual = Boolean.TRUE.equals(request.getIsActual());
        extra.put("isActual", isActual);
        extra.put("payMethod", request.getPayMethod());
        extra.put("virtualAmount", FinExtras.nonNull(request.getVirtualAmount()));
        extra.put("actualTotal", FinExtras.nonNull(request.getActualTotal()));
        extra.put("discountAmount", FinExtras.nonNull(request.getDiscountAmount()));
        extra.put("bankAmount", FinExtras.nonNull(request.getBankAmount()));
        extra.put("revenueAmount", FinExtras.nonNull(request.getRevenueAmount()));
        extra.put("deductStores", storeRows(request.getDeductStores()));
        extra.put("bd", StringUtils.hasText(request.getBd()) ? request.getBd() : FinExtras.DASH);
        extra.put("remark", request.getRemark() == null ? "" : request.getRemark());

        if (!workflowConfigService.isApprovalEnabled("recharge")) {
            return createApprovalDirect("recharge", request.getGroupId(), request.getGroupName(), request.getBrand(), extra);
        }
        return createApproval("recharge", request.getGroupId(), request.getGroupName(), request.getBrand(), extra);
    }

    /** 审批停用时直接执行：不创建审批记录，直接写入业务数据，返回 DIRECT-EXEC 标记 */
    private String createApprovalDirect(String approvalType, String groupCode, String groupName,
                                        String brand, Map<String, Object> extra) {
        String flowRuleKey = BizSeqService.flowRuleKey(approvalType);
        if (flowRuleKey == null) {
            throw new BusinessException("未知的審批類型: " + approvalType);
        }
        LocalDateTime now = LocalDateTime.now();

        // 构造内存中的审批对象（不入库），仅用于传递业务参数给 writeChainService
        FinApproval approval = new FinApproval();
        boolean v2=Boolean.TRUE.equals(extra.get("billingContractV2"));
        approval.setFlowNo(v2?bizSeqService.next(flowRuleKey):DIRECT_EXEC_MARKER);
        approval.setApprovalType(approvalType);
        approval.setGroupCode(groupCode);
        approval.setGroupName(groupName);
        approval.setBrand(brand);
        applyBilling(approval,extra);
        approval.setExtra(JsonUtils.toJson(extra));

        // 直接执行业务写入（批次/明细/欠款单/余额变动）
        writeChainService.writeApprovedRecords(approval,now);
        return v2?approval.getFlowNo():DIRECT_EXEC_MARKER;
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public String submitTransfer(TransferApplyDTO request) {
        requireText(request.getFromGroupId(), "请选择转出集团");
        requireText(request.getToGroupId(), "请选择转入集团");
        if (request.getFromGroupId().equals(request.getToGroupId())) {
            throw new BusinessException("轉出集團與轉入集團不能相同");
        }
        BigDecimal amount = FinExtras.nonNull(request.getTransferAmount());
        if (amount.compareTo(BigDecimal.ZERO) <= 0) {
            throw new BusinessException("轉賬金額必須大於 0");
        }
        FinAccount from = requireWallet(request,request.getFromGroupId(),request.getBrand());
        if (FinExtras.nonNull(from.getVirtualBalance()).compareTo(amount) < 0) {
            throw new BusinessException("轉賬金額超出轉出集團推廣金餘額");
        }
        // 风控拦截：转账按 FIFO 拆分会触碰含未结清欠款的批次时禁止发起（白名单集团同样受限）
        List<FinRiskService.FinTransferBlock> blocks =
                finRiskService.checkTransferBatches(request.getFromGroupId(),request.getBrand(),request.billingCurrency(),amount);
        if (!blocks.isEmpty()) {
            String batchNos = blocks.stream().map(FinRiskService.FinTransferBlock::batchNo)
                    .distinct().reduce((a, b) -> a + "、" + b).orElse("");
            throw new BusinessException("本次轉賬將扣及充值批次「" + batchNos
                    + "」，该批次尚有未结清欠款，禁止发起转账；如需转账请先结清对应批次欠款");
        }

        Map<String, Object> extra = new LinkedHashMap<>();
        attachBilling(extra,request);
        extra.put("fromGroupId", request.getFromGroupId());
        extra.put("fromGroupName", request.getFromGroupName());
        extra.put("fromVirtualBalance", FinExtras.nonNull(from.getVirtualBalance()));
        extra.put("toGroupId", request.getToGroupId());
        extra.put("toGroupName", request.getToGroupName());
        extra.put("transferAmount", amount);
        extra.put("remark", request.getRemark() == null ? "" : request.getRemark());

        if (!workflowConfigService.isApprovalEnabled("transfer")) {
            return createApprovalDirect("transfer", request.getFromGroupId(), request.getFromGroupName(),
                    request.getBrand(), extra);
        }
        return createApproval("transfer", request.getFromGroupId(), request.getFromGroupName(),
                request.getBrand(), extra);
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public String submitDeduct(DeductApplyDTO request) {
        requireText(request.getGroupId(), "请选择扣款集团");
        BigDecimal amount = FinExtras.nonNull(request.getDeductAmount());
        if (amount.compareTo(BigDecimal.ZERO) <= 0) {
            throw new BusinessException("扣款金額必須大於 0");
        }
        FinAccount account = requireWallet(request,request.getGroupId(),request.getBrand());
        if (FinExtras.nonNull(account.getVirtualBalance()).compareTo(amount) < 0) {
            throw new BusinessException("扣款金額超出集團推廣金餘額");
        }
        String method = StringUtils.hasText(request.getDeductMethod()) ? request.getDeductMethod() : "account";
        if ("batch".equals(method) && !StringUtils.hasText(request.getBatchNo())) {
            throw new BusinessException("批次扣款需指定充值批次");
        }
        // 消费风控：仅消费扣款纳入限额管控（账户扣款/批次扣款为财务资金回收操作，不受限）
        if ("consume".equals(method)) {
            if (request.getResolvedContext()==null) finRiskService.requireConsumable(request.getGroupId(),request.getBrand(),amount);
            else finRiskService.requireConsumable(request.getGroupId(),request.getBrand(),request.billingCurrency(),amount);
        }

        Map<String, Object> extra = new LinkedHashMap<>();
        attachBilling(extra,request);
        extra.put("deductMethod", method);
        extra.put("deductAmount", amount);
        extra.put("virtualBalance", FinExtras.nonNull(account.getVirtualBalance()));
        extra.put("consumeChannel", nullToEmpty(request.getConsumeChannel()));
        extra.put("consumeStore", nullToEmpty(request.getConsumeStore()));
        extra.put("consumeType", nullToEmpty(request.getConsumeType()));
        extra.put("consumeBd", StringUtils.hasText(request.getConsumeBd()) ? request.getConsumeBd() : FinExtras.DASH);
        extra.put("batchNo", nullToEmpty(request.getBatchNo()));
        extra.put("batchDeductible", FinExtras.nonNull(request.getBatchDeductible()));
        extra.put("batchSettlement", nullToEmpty(request.getBatchSettlement()));
        extra.put("remark", request.getRemark() == null ? "" : request.getRemark());

        if (!workflowConfigService.isApprovalEnabled("deduct")) {
            return createApprovalDirect("deduct", request.getGroupId(), request.getGroupName(), request.getBrand(), extra);
        }
        return createApproval("deduct", request.getGroupId(), request.getGroupName(), request.getBrand(), extra);
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public String submitMerge(MergeApplyDTO request) {
        requireText(request.getSourceGroupId(), "请选择注销集团");
        requireText(request.getTargetGroupId(), "请选择存续集团");
        if (request.getSourceGroupId().equals(request.getTargetGroupId())) {
            throw new BusinessException("注銷集團與存續集團不能相同");
        }
        // 注销集团：未充值开户或余额为 0 时无资金可并，直接拦截
        FinAccount source = findWallet(request,request.getSourceGroupId(),request.getBrand());
        if (source == null || FinExtras.nonNull(source.getVirtualBalance()).compareTo(BigDecimal.ZERO) <= 0) {
            throw new BusinessException("集團 " + request.getSourceGroupId() + " 品牌 " + brandLabel(request.getBrand())
                    + " 推广金账户余额为 0，无需合并推广金申请");
        }
        source = requireWallet(request,request.getSourceGroupId(),request.getBrand());
        // 存续集团：余额为 0（未开户）也可接收资产，先自动零余额开户再校验状态
        createWallet(request,request.getTargetGroupId(),request.getTargetGroupName(),request.getBrand());
        FinAccount target = requireWallet(request,request.getTargetGroupId(),request.getBrand());

        // 欠款偿还金额必须恰好等于注销集团待还欠款总额
        BigDecimal debtTotal = unsettledDebtTotal(request.getSourceGroupId(),request.getBrand(),request.billingCurrency());
        BigDecimal repayTotal = BigDecimal.ZERO;
        for (StoreAmountDTO store : storeList(request.getRepayStores())) {
            repayTotal = repayTotal.add(FinExtras.nonNull(store.getAmount()));
        }
        if (debtTotal.compareTo(BigDecimal.ZERO) > 0 && repayTotal.compareTo(debtTotal) != 0) {
            throw new BusinessException("償還金額合計 " + repayTotal.toPlainString()
                    + " 与注销集团待还欠款总额 " + debtTotal.toPlainString() + " 不一致");
        }
        if (repayTotal.compareTo(FinExtras.nonNull(source.getVirtualBalance())) > 0) {
            throw new BusinessException("注銷集團推廣金餘額不足以償還欠款");
        }

        Map<String, Object> extra = new LinkedHashMap<>();
        attachBilling(extra,request);
        extra.put("sourceGroupId", request.getSourceGroupId());
        extra.put("sourceGroupName", request.getSourceGroupName());
        extra.put("sourceVirtualBalance", FinExtras.nonNull(source.getVirtualBalance()));
        extra.put("sourceDebtAmount", debtTotal);
        extra.put("targetGroupId", request.getTargetGroupId());
        extra.put("targetGroupName", request.getTargetGroupName());
        extra.put("repayStores", storeRows(request.getRepayStores()));
        extra.put("remark", request.getRemark() == null ? "" : request.getRemark());

        if (!workflowConfigService.isApprovalEnabled("merge")) {
            // 审批停用：不冻结账户，直接执行合并业务
            return createApprovalDirect("merge", request.getSourceGroupId(), request.getSourceGroupName(),
                    request.getBrand(), extra);
        }
        String flowNo = createApproval("merge", request.getSourceGroupId(), request.getSourceGroupName(),
                request.getBrand(), extra);
        // 合并申请提交即冻结双方账户，避免审批期间余额变动
        if (request.getResolvedContext()==null) {
            accountService.updateStatus(source.getGroupCode(),request.getBrand(),FinAccountServiceImpl.STATUS_MERGE_FROZEN);
            accountService.updateStatus(target.getGroupCode(),request.getBrand(),FinAccountServiceImpl.STATUS_MERGE_FROZEN);
        } else {
            accountService.updateStatus(source.getGroupCode(),request.getBrand(),request.billingCurrency(),FinAccountServiceImpl.STATUS_MERGE_FROZEN);
            accountService.updateStatus(target.getGroupCode(),request.getBrand(),request.billingCurrency(),FinAccountServiceImpl.STATUS_MERGE_FROZEN);
        }
        return flowNo;
    }

    /**
     * 开放给非财务业务域的流程提交入口（当前调用方：赠送管理）。
     * <p>与财务四类同走一份状态机：动态节点解析、节点审批人回填、biz_oa_request 双写都在这里完成，
     * 不允许业务服务自己 insert 一条 biz_fin_approval 绕过它。
     */
    @Override
    @Transactional(rollbackFor = Exception.class)
    public String submitApprovalFlow(String approvalType, String groupCode, String groupName, String brand,
                                     Map<String, Object> extra) {
        return createApproval(approvalType, groupCode, groupName, brand, extra);
    }

    /** 写入审批流程主记录，返回流程编号 */
    private String createApproval(String approvalType, String groupCode, String groupName,
                                  String brand, Map<String, Object> extra) {
        SysUser current = operatorResolver.currentUser();
        String flowRuleKey = BizSeqService.flowRuleKey(approvalType);
        if (flowRuleKey == null) {
            throw new BusinessException("未知的審批類型: " + approvalType);
        }
        FinApproval approval = new FinApproval();
        approval.setFlowNo(bizSeqService.next(flowRuleKey));
        approval.setApprovalType(approvalType);
        approval.setGroupCode(groupCode);
        approval.setGroupName(groupName);
        approval.setBrand(brand);
        applyBilling(approval,extra);
        approval.setApplicant(operatorResolver.operatorSignature(current));
        approval.setApplyTime(LocalDateTime.now());
        approval.setBizApproveStatus(FLOW_PENDING);
        approval.setOpsApproveStatus(FLOW_PENDING);
        approval.setFinApproveStatus(FLOW_PENDING);
        approval.setFlowStatus(FLOW_PENDING);
        approval.setExtra(JsonUtils.toJson(extra));
        approval.setUpdatedBy(operatorResolver.currentOperatorName());

        // ── 动态节点解析：读取流程配置中的节点和路由规则 ──
        List<ApprovalNodeInstance> dynamicNodes = resolveDynamicNodes(approvalType, brand, current);
        if (dynamicNodes != null && !dynamicNodes.isEmpty()) {
            approval.setApprovalNodes(JsonUtils.toJson(dynamicNodes));
            // 向下兼容：将第一个节点映射到 biz 列，第二个到 ops，第三个到 fin
            for (int i = 0; i < dynamicNodes.size() && i < 3; i++) {
                ApprovalNodeInstance node = dynamicNodes.get(i);
                String approverNames = node.getApprovers().stream()
                        .map(ApproverInstance::getName).reduce((a, b) -> a + "," + b).orElse("");
                switch (i) {
                    case 0 -> { approval.setBizApprover(approverNames); }
                    case 1 -> { approval.setOpsApprover(approverNames); }
                    case 2 -> { approval.setFinApprover(approverNames); }
                }
            }
        }

        approvalMapper.insert(approval);
        // 双写：同步到 biz_oa_request（流程事项菜单数据源）
        syncToOaRequest(approval);
        return approval.getFlowNo();
    }

    /**
     * 动态节点解析：读取流程配置 → 匹配路由规则 → 解析每个激活节点的审批人
     * 如果流程配置中没有 nodesConfig/routingRules，返回 null（降级为旧的固定三级审批）
     */
    private List<ApprovalNodeInstance> resolveDynamicNodes(String approvalType, String brand, SysUser initiator) {
        WorkflowConfig config;
        try {
            config = workflowConfigMapper.selectOne(
                    new LambdaQueryWrapper<WorkflowConfig>()
                            .eq(WorkflowConfig::getFlowType, approvalType));
        } catch (Exception e) {
            // 数据库尚未迁移新列时降级为旧逻辑（避免阻塞业务提交）
            log.warn("读取流程动态配置失败（可能未执行迁移脚本），降级为固定三级审批: {}", e.getMessage());
            return null;
        }
        if (config == null || config.getNodesConfig() == null || config.getRoutingRules() == null) {
            return null; // 无动态配置，降级为旧逻辑
        }

        // 解析节点配置和路由规则
        List<Map<String, Object>> nodesConfig = JsonUtils.parseMapList(config.getNodesConfig());
        List<Map<String, Object>> routingRules = JsonUtils.parseMapList(config.getRoutingRules());
        if (nodesConfig.isEmpty() || routingRules.isEmpty()) {
            return null;
        }

        // 匹配路由规则（按优先级排序，取第一条匹配的）
        Map<String, Object> matchedRule = routingRules.stream()
                .sorted((a, b) -> {
                    int pa = a.get("priority") instanceof Number ? ((Number) a.get("priority")).intValue() : 999;
                    int pb = b.get("priority") instanceof Number ? ((Number) b.get("priority")).intValue() : 999;
                    return Integer.compare(pa, pb);
                })
                .findFirst().orElse(null);

        if (matchedRule == null) {
            return null;
        }

        // 获取激活的节点 ID 列表
        @SuppressWarnings("unchecked")
        List<String> activatedNodeIds = (List<String>) matchedRule.get("activatedNodeIds");
        if (activatedNodeIds == null || activatedNodeIds.isEmpty()) {
            return null;
        }

        // 对每个激活节点解析审批人
        Long initiatorDeptId = initiator != null ? initiator.getDepartmentId() : null;
        List<ApprovalNodeInstance> result = new ArrayList<>();
        for (String nodeId : activatedNodeIds) {
            Map<String, Object> nodeConfig = nodesConfig.stream()
                    .filter(n -> nodeId.equals(n.get("id")))
                    .findFirst().orElse(null);
            if (nodeConfig == null) continue;

            ApprovalNodeInstance instance = new ApprovalNodeInstance();
            instance.setNodeId(nodeId);
            instance.setNodeName((String) nodeConfig.get("name"));

            // 解析 approverConfig（支持按品牌区分）
            @SuppressWarnings("unchecked")
            Map<String, Object> approverConfig = (Map<String, Object>) nodeConfig.get("approverConfig");
            if (approverConfig == null) continue;

            boolean byBrand = Boolean.TRUE.equals(approverConfig.get("byBrand"));
            Map<String, Object> setting;
            if (byBrand && brand != null) {
                @SuppressWarnings("unchecked")
                Map<String, Object> brands = (Map<String, Object>) approverConfig.get("brands");
                setting = brands != null ? (Map<String, Object>) brands.get(brand) : null;
                if (setting == null) {
                    @SuppressWarnings("unchecked")
                    Map<String, Object> defaultSetting = (Map<String, Object>) approverConfig.get("default");
                    setting = defaultSetting;
                }
            } else {
                @SuppressWarnings("unchecked")
                Map<String, Object> defaultSetting = (Map<String, Object>) approverConfig.get("default");
                setting = defaultSetting;
            }
            if (setting == null) continue;

            String approverType = (String) setting.get("approverType");
            @SuppressWarnings("unchecked")
            List<String> approverIds = (List<String>) setting.get("approverIds");
            String approvalRule = (String) setting.get("approvalRule");

            instance.setApprovalRule(approvalRule != null ? approvalRule : "any");

            // 调用解析服务
            List<ApproverInstance> approvers = approverResolverService.resolve(approverType, approverIds, initiatorDeptId);

            // 空校验：非 initiator_leader 类型时，解析为空则阻止提交
            if (approvers.isEmpty() && !"initiator_leader".equals(approverType)) {
                String brandLabel = byBrand ? "（品牌 " + brand + "）" : "";
                throw new BusinessException(
                        String.format("「%s」节点%s未找到审批人，请先完善配置", instance.getNodeName(), brandLabel));
            }

            instance.setApprovers(approvers);
            result.add(instance);
        }

        return result.isEmpty() ? null : result;
    }

    @Override
    @Transactional(rollbackFor=Exception.class)
    public ApproveResultVO approve(String flowNo,long expectedApprovalVersion,String expectedNodeKey) {
        FinApproval approval=requirePendingApproval(flowNo);
        FinApprovalVO snapshot=FinApprovalVO.from(approval);
        if (snapshot.getApprovalVersion()!=expectedApprovalVersion || !java.util.Objects.equals(snapshot.getExpectedNodeKey(),expectedNodeKey))
            throw new com.mftb.admin.service.support.BillingException(409,"APPROVAL_NODE_CHANGED","審批節點已更新，不能重复推进下一节点");
        return approveLocked(approval);
    }

    /* ==================== 审批流转 ==================== */

    @Override
    @Transactional(rollbackFor = Exception.class)
    public ApproveResultVO approve(String flowNo) {
        return approveLocked(requirePendingApproval(flowNo));
    }

    /** 同一锁定快照完成节点断言及推进，不重新加载另一份节点状态。 */
    private ApproveResultVO approveLocked(FinApproval approval) {
        SysUser current = operatorResolver.currentUser();
        LocalDateTime now = LocalDateTime.now();
        String approver = operatorResolver.operatorSignature(current);

        if (FLOW_PENDING.equals(approval.getBizApproveStatus())) {
            requireNodeRole(approval, NODE_POS_BIZ, current, ROLE_BIZ, NODE_BIZ);
            approval.setBizApprover(approver);
            approval.setBizApproveTime(now);
            approval.setBizApproveStatus(FLOW_APPROVED);
            saveNode(approval);
            return ApproveResultVO.of(NODE_BIZ, false, NODE_OPS);
        }
        if (FLOW_PENDING.equals(approval.getOpsApproveStatus())) {
            requireNodeRole(approval, NODE_POS_OPS, current, ROLE_OPS, NODE_OPS);
            approval.setOpsApprover(approver);
            approval.setOpsApproveTime(now);
            approval.setOpsApproveStatus(FLOW_APPROVED);
            saveNode(approval);
            return ApproveResultVO.of(NODE_OPS, false, NODE_FIN);
        }
        if (FLOW_PENDING.equals(approval.getFinApproveStatus())) {
            requireNodeRole(approval, NODE_POS_FIN, current, ROLE_FIN, NODE_FIN);
            approval.setFinApprover(approver);
            approval.setFinApproveTime(now);
            approval.setFinApproveStatus(FLOW_APPROVED);
            approval.setFlowStatus(FLOW_APPROVED);
            saveNode(approval);
            if ("gift".equals(approval.getApprovalType())) {
                // 赠送审批通过：按流程快照入账赠送额度（或改判存量待审批记录）
                activateGiftRecord(approval);
            } else {
                // 财务审批通过 → 同事务写入批次/明细/欠款单/账户余额
                writeChainService.writeApprovedRecords(approval, now);
            }
            return ApproveResultVO.of(NODE_FIN, true, null);
        }
        throw new BusinessException("該流程沒有待審批節點");
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public String reject(String flowNo, String reason) {
        if (!StringUtils.hasText(reason)) {
            throw new BusinessException("請填寫駁回原因");
        }
        FinApproval approval = requirePendingApproval(flowNo);
        SysUser current = operatorResolver.currentUser();
        LocalDateTime now = LocalDateTime.now();
        String approver = operatorResolver.operatorSignature(current);
        String nodeName;

        if (FLOW_PENDING.equals(approval.getBizApproveStatus())) {
            requireNodeRole(approval, NODE_POS_BIZ, current, ROLE_BIZ, NODE_BIZ);
            approval.setBizApprover(approver);
            approval.setBizApproveTime(now);
            approval.setBizApproveStatus(FLOW_REJECTED);
            nodeName = NODE_BIZ;
        } else if (FLOW_PENDING.equals(approval.getOpsApproveStatus())) {
            requireNodeRole(approval, NODE_POS_OPS, current, ROLE_OPS, NODE_OPS);
            approval.setOpsApprover(approver);
            approval.setOpsApproveTime(now);
            approval.setOpsApproveStatus(FLOW_REJECTED);
            nodeName = NODE_OPS;
        } else if (FLOW_PENDING.equals(approval.getFinApproveStatus())) {
            requireNodeRole(approval, NODE_POS_FIN, current, ROLE_FIN, NODE_FIN);
            approval.setFinApprover(approver);
            approval.setFinApproveTime(now);
            approval.setFinApproveStatus(FLOW_REJECTED);
            nodeName = NODE_FIN;
        } else {
            throw new BusinessException("該流程沒有待審批節點");
        }

        approval.setFlowStatus(FLOW_REJECTED);
        approval.setRejectReason(reason);
        saveNode(approval);
        // 合并流程驳回后解除双方账户合并冻结
        releaseMergeFreeze(approval);
        // 赠送流程驳回后更新赠送记录审批状态为驳回
        if ("gift".equals(approval.getApprovalType())) {
            rejectGiftRecord(approval.getFlowNo());
        }
        return nodeName;
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public void cancel(String flowNo) {
        FinApproval approval = requirePendingApproval(flowNo);
        approval.setFlowStatus(FLOW_CANCELLED);
        saveNode(approval);
        releaseMergeFreeze(approval);
    }

    /** 合并流程终止（驳回/撤销）时解除双方账户合并冻结 */
    private void releaseMergeFreeze(FinApproval approval) {
        if (!"merge".equals(approval.getApprovalType())) {
            return;
        }
        Map<String, Object> extra = JsonUtils.parseMap(approval.getExtra());
        restoreAccount(approval.getGroupCode(),approval.getBrand(),approval.getCurrencyCode());
        restoreAccount(FinExtras.text(extra,"targetGroupId"),approval.getBrand(),approval.getCurrencyCode());
    }

    /**
     * 赠送审批全部通过后落实额度。
     * <p>两条路径：存量流程提交时已预写一条「未审批」记录 → 只改状态；
     * 新链路（POST /gifts/approvals）只建流程不预写记录 → 按 extra 快照新建。
     * <p>入账失败（门店/集团已删、快照缺字段）直接抛出：本方法在审批事务内，
     * 抛出会让整次通过回滚、流程停在 pending，远好于“已通过但额度没到账”。
     */
    private void activateGiftRecord(FinApproval approval) {
        String flowNo = approval.getFlowNo();
        BizGiftRecord pending = giftRecordMapper.selectOne(
                new LambdaQueryWrapper<BizGiftRecord>()
                        .eq(BizGiftRecord::getApprovalNo, flowNo)
                        .eq(BizGiftRecord::getApprovalStatus, 1)
                        .last("LIMIT 1"));
        if (pending != null) {
            pending.setApprovalStatus(2); // 已审批
            pending.setUpdatedBy(operatorResolver.currentOperatorName());
            giftRecordMapper.updateById(pending);
            return;
        }
        if (giftApprovalSupport.existsByApprovalNo(flowNo)) {
            // 已有入账记录但状态不是「未审批」：重复推进靠行锁+流程状态拦，这里只兑并发漂移
            log.warn("赠送流程 {} 已存在赠送记录，跳过重复入账", flowNo);
            return;
        }
        giftApprovalSupport.insertApproved(giftApprovalSupport.commandFromApproval(approval));
    }

    /** 赠送审批驳回后：将赠送记录审批状态更新为驳回(3) */
    private void rejectGiftRecord(String flowNo) {
        BizGiftRecord record = giftRecordMapper.selectOne(
                new LambdaQueryWrapper<BizGiftRecord>()
                        .eq(BizGiftRecord::getApprovalNo, flowNo)
                        .eq(BizGiftRecord::getApprovalStatus, 1));
        if (record != null) {
            record.setApprovalStatus(3); // 驳回
            record.setUpdatedBy(operatorResolver.currentOperatorName());
            giftRecordMapper.updateById(record);
        }
    }

    /** 合并冻结账户恢复正常状态 */
    private void restoreAccount(String groupCode,String brand,String currencyCode) {
        if (groupCode == null) {
            return;
        }
        FinAccount account=accountService.find(groupCode,brand,currencyCode);
        if (account!=null && FinAccountServiceImpl.STATUS_MERGE_FROZEN.equals(account.getStatus())) {
            accountService.updateStatus(groupCode,brand,currencyCode,FinAccountServiceImpl.STATUS_NORMAL);
        }
    }

    /**
     * 节点审批权限校验：动态节点命中当前登录人、或绑定对应审批角色、或超管。
     * <p>为什么要加动态节点这一路：流程配置可以把审批人解析为具体员工/部门主管，
     * 界面把他们显示为「节点审批人」，但仅按 FIN_* 角色码判定会将他们全部拦在审批外。
     * 只新加一条放行路径，不删角色码判定（财务链路的存量行为不变）。
     */
    private void requireNodeRole(FinApproval approval, int nodePos, SysUser current, String roleCode, String nodeName) {
        if (current == null) {
            throw new BusinessException(ResultCode.UNAUTHORIZED.getCode(), "登录状态已失效，请重新登录");
        }
        if (operatorResolver.isAdmin(current)) {
            return;
        }
        if (isNodeApprover(approval, nodePos, current.getId())) {
            return;
        }
        Set<String> roleCodes = operatorResolver.functionRoleCodes(current);
        if (!roleCodes.contains(roleCode)) {
            throw new BusinessException(ResultCode.FORBIDDEN.getCode(),
                    "您没有「" + nodeName + "」节点的审批权限");
        }
    }

    /**
     * 当前登录人是否被解析到了指定待审节点的审批人里。
     * <p>按 userId 精确匹配，不用姓名签名比对：同名员工或改名会把另一个人误判为有权。
     * 只认当前节点（nodePos），避免被配在第 3 节点的人提前审批第 1 节点。
     */
    private static boolean isNodeApprover(FinApproval approval, int nodePos, Long userId) {
        if (approval == null || userId == null || !StringUtils.hasText(approval.getApprovalNodes())) {
            return false;
        }
        List<ApprovalNodeInstance> nodes = JsonUtils.parseList(approval.getApprovalNodes(), ApprovalNodeInstance.class);
        if (nodes.size() <= nodePos) {
            return false;
        }
        List<ApproverInstance> approvers = nodes.get(nodePos).getApprovers();
        if (approvers == null) {
            return false;
        }
        return approvers.stream().anyMatch(a -> userId.equals(a.getUserId()));
    }

    private void saveNode(FinApproval approval) {
        approval.setUpdatedBy(operatorResolver.currentOperatorName());
        approvalMapper.updateById(approval);
        // 双写：同步到 biz_oa_request（流程事项菜单数据源）
        syncToOaRequest(approval);
    }

    /* ==================== 公共方法 ==================== */

    private FinApproval requireApproval(String flowNo) {
        FinApproval approval = approvalMapper.selectOne(
                new LambdaQueryWrapper<FinApproval>().eq(FinApproval::getFlowNo, flowNo));
        if (approval == null) {
            throw new BusinessException(ResultCode.NOT_FOUND.getCode(), "审批流程不存在: " + flowNo);
        }
        return approval;
    }

    /**
     * 查询审批记录并加行锁（SELECT ... FOR UPDATE），防止并发审批操作导致数据不一致。
     * 仅用于 approve/reject/cancel 等写操作。
     */
    private FinApproval requireApprovalForUpdate(String flowNo) {
        FinApproval approval = approvalMapper.selectOne(
                new LambdaQueryWrapper<FinApproval>()
                        .eq(FinApproval::getFlowNo, flowNo)
                        .last("FOR UPDATE"));
        if (approval == null) {
            throw new BusinessException(ResultCode.NOT_FOUND.getCode(), "审批流程不存在: " + flowNo);
        }
        return approval;
    }

    private FinApproval requirePendingApproval(String flowNo) {
        FinApproval approval = requireApprovalForUpdate(flowNo);  // 使用行锁防止并发竞态
        if (!FLOW_PENDING.equals(approval.getFlowStatus())) {
            throw new BusinessException("該流程已結束，無法繼續操作");
        }
        return approval;
    }

    /** 集团未结清欠款合计 */
    private BigDecimal unsettledDebtTotal(String groupCode,String brand,String currencyCode) {
        List<FinDebtBill> bills = debtBillMapper.selectList(
                new LambdaQueryWrapper<FinDebtBill>()
                        .eq(FinDebtBill::getGroupCode,groupCode)
                        .eq(FinDebtBill::getBrand,brand)
                        .eq(FinDebtBill::getCurrencyCode,currencyCode)
                        .eq(FinDebtBill::getStatus, "unsettled"));
        BigDecimal total = BigDecimal.ZERO;
        for (FinDebtBill bill : bills) {
            total = total.add(FinExtras.nonNull(bill.getRemainAmount()));
        }
        return total;
    }

    /** 门店明细转 extra 结构（键名与前端一致） */
    private List<Map<String, Object>> storeRows(List<StoreAmountDTO> stores) {
        return storeList(stores).stream().map(store -> {
            Map<String, Object> row = new LinkedHashMap<>();
            row.put("storeId", store.getStoreId());
            row.put("storeLabel", store.getStoreLabel());
            if (StringUtils.hasText(store.getBd())) {
                row.put("bd", store.getBd());
            }
            row.put("amount", FinExtras.nonNull(store.getAmount()));
            return row;
        }).toList();
    }

    private List<StoreAmountDTO> storeList(List<StoreAmountDTO> stores) {
        return stores == null ? List.of() : stores;
    }

    /** 品牌展示名（flashBee=闪蜂） */
    private static String brandLabel(String brand) {
        return "flashBee".equals(brand) ? "闪蜂" : String.valueOf(brand);
    }

    private static void requireText(String value, String message) {
        if (!StringUtils.hasText(value)) {
            throw new BusinessException(message);
        }
    }

    private static String nullToEmpty(String value) {
        return value == null ? "" : value;
    }

    /**
     * 将财务审批记录同步到 biz_oa_request 表（双写）
     * 用于流程事项菜单展示，确保审批中心操作自动同步到 OA 中心
     */
    private void syncToOaRequest(FinApproval approval) {
        try {
            OaRequest oa = oaRequestMapper.selectOne(
                    new LambdaQueryWrapper<OaRequest>().eq(OaRequest::getFlowNo, approval.getFlowNo()));
            if (oa == null) {
                oa = new OaRequest();
                oa.setFlowNo(approval.getFlowNo());
                oa.setProcessCode(approval.getApprovalType());
                oa.setTitle(approval.getApprovalType() + "申請 " + approval.getApplicant());
                oa.setApplicant(approval.getApplicant());
                oa.setGroupId(approval.getGroupCode());
                oa.setGroupName(approval.getGroupName());
                oa.setBrand(approval.getBrand());
                oa.setApplyTime(approval.getApplyTime());
                oa.setCurrentNodeName(resolveCurrentNodeName(approval));
                oa.setCurrentApprover(resolveCurrentApprover(approval));
            } else {
                oa.setCurrentNodeName(resolveCurrentNodeName(approval));
                oa.setCurrentApprover(resolveCurrentApprover(approval));
            }
            oa.setFlowStatus(approval.getFlowStatus());
            oa.setBizApprover(approval.getBizApprover());
            oa.setBizApproveTime(approval.getBizApproveTime());
            oa.setBizApproveStatus(approval.getBizApproveStatus());
            oa.setOpsApprover(approval.getOpsApprover());
            oa.setOpsApproveTime(approval.getOpsApproveTime());
            oa.setOpsApproveStatus(approval.getOpsApproveStatus());
            oa.setFinApprover(approval.getFinApprover());
            oa.setFinApproveTime(approval.getFinApproveTime());
            oa.setFinApproveStatus(approval.getFinApproveStatus());
            oa.setRejectReason(approval.getRejectReason());
            if (FLOW_APPROVED.equals(approval.getFlowStatus()) || FLOW_REJECTED.equals(approval.getFlowStatus())) {
                oa.setCompleteTime(LocalDateTime.now());
            }
            if (FLOW_CANCELLED.equals(approval.getFlowStatus())) {
                oa.setCancelTime(LocalDateTime.now());
            }
            if (oa.getId() == null) {
                oaRequestMapper.insert(oa);
            } else {
                oaRequestMapper.updateById(oa);
            }
        } catch (Exception e) {
            log.warn("同步审批记录到 biz_oa_request 失败: flowNo={}, error={}", approval.getFlowNo(), e.getMessage());
        }
    }

    /** 根据审批状态推导当前待审节点名称 */
    private static String resolveCurrentNodeName(FinApproval approval) {
        if (!FLOW_PENDING.equals(approval.getFlowStatus())) return "";
        if (FLOW_PENDING.equals(approval.getBizApproveStatus())) return NODE_BIZ;
        if (FLOW_PENDING.equals(approval.getOpsApproveStatus())) return NODE_OPS;
        return NODE_FIN;
    }

    /** 根据当前待审节点推导当前审批人 */
    private static String resolveCurrentApprover(FinApproval approval) {
        if (!FLOW_PENDING.equals(approval.getFlowStatus())) return "";
        if (FLOW_PENDING.equals(approval.getBizApproveStatus())) return approval.getBizApprover();
        if (FLOW_PENDING.equals(approval.getOpsApproveStatus())) return approval.getOpsApprover();
        return approval.getFinApprover();
    }

    @Override
    public Map<String, Object> debugExtra(String flowNo) {
        FinApproval approval = approvalMapper.selectOne(
                new LambdaQueryWrapper<FinApproval>()
                        .eq(FinApproval::getFlowNo, flowNo));
        if (approval == null) {
            return null;
        }
        Map<String, Object> data = new LinkedHashMap<>();
        data.put("flowNo", approval.getFlowNo());
        data.put("groupCode", approval.getGroupCode());
        data.put("groupName", approval.getGroupName());
        data.put("brand", approval.getBrand());
        data.put("approvalType", approval.getApprovalType());
        data.put("bizApproveStatus", approval.getBizApproveStatus());
        data.put("opsApproveStatus", approval.getOpsApproveStatus());
        data.put("extra", approval.getExtra());
        return data;
    }
}
