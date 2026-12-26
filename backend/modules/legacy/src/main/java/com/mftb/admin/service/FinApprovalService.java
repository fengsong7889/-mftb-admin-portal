package com.mftb.admin.service;

import com.mftb.admin.dto.ApproveResultVO;
import com.mftb.admin.dto.DeductApplyDTO;
import com.mftb.admin.dto.FinApprovalQuery;
import com.mftb.admin.dto.FinApprovalVO;
import com.mftb.admin.dto.MergeApplyDTO;
import com.mftb.admin.dto.PageResult;
import com.mftb.admin.dto.RechargeApplyDTO;
import com.mftb.admin.dto.TransferApplyDTO;

import java.util.Map;

/**
 * 财务审批流程服务（申请提交 + 三级审批流转）
 */
public interface FinApprovalService {

    /** 审批中心分页查询 */
    PageResult<FinApprovalVO> page(FinApprovalQuery query);

    /** 审批详情 */
    FinApprovalVO detail(String flowNo);

    /** 提交推广金充值申请，返回流程编号 */
    String submitRecharge(RechargeApplyDTO request);

    /** 提交推广金转账申请，返回流程编号 */
    String submitTransfer(TransferApplyDTO request);

    /** 提交推广金扣款申请，返回流程编号 */
    String submitDeduct(DeductApplyDTO request);

    /** 提交商户合并申请，返回流程编号 */
    String submitMerge(MergeApplyDTO request);

    /**
     * 提交一条通用审批流程（财务四类以外的业务域复用同一套节点解析与 OA 双写）。
     * <p>为什么要开放这个入口：赠送等类型的流程记录过去由业务服务自己 insert，
     * 既不解析动态审批节点（审批人列全空）、也不同步 biz_oa_request（「流程事项」里看不到），
     * group_code 口径还容易与数据范围不一致。收拢到这里后只有一份状态机。
     *
     * @param approvalType 审批类型（需已在 BizSeqService.flowRuleKey 登记编号规则）
     * @param groupCode    集团业务编码（biz_merchant_group.group_code，不是主键）
     * @param extra        申请表单快照
     * @return 流程编号
     */
    String submitApprovalFlow(String approvalType, String groupCode, String groupName, String brand,
                              Map<String, Object> extra);

    /** 通过当前待审节点（财务节点通过后同事务写入批次/明细/欠款/余额） */
    ApproveResultVO approve(String flowNo);
    ApproveResultVO approve(String flowNo,long expectedApprovalVersion,String expectedNodeKey);

    /** 驳回当前待审节点，返回被驳回的节点名称 */
    String reject(String flowNo, String reason);

    /** 撤销申请（仅审批中流程可撤销） */
    void cancel(String flowNo);

    /** 诊断接口：查看审批记录原始 extra 数据 */
    Map<String, Object> debugExtra(String flowNo);
}
