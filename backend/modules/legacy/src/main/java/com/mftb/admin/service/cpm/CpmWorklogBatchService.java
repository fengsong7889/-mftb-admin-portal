/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」后端服务的组成部分，属专有代码。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.service.cpm;

import com.mftb.admin.common.BusinessException;
import com.mftb.admin.dto.CpmWorklogDto;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;

import java.util.List;
import java.util.Set;

/**
 * 台账批量操作：把「多选后一次动作」翻译成对每一条的既有单条入口调用。
 *
 * <p><b>为什么不在本类里自己拼 SQL / 自己开事务</b>：单条入口（updateTask / restoreState /
 * deleteTask）已经承载了归属校验、版本乐观锁、进度流水、RDM 回写与取消态拒写等全部口径。
 * 批量若另写一套，等于给同一批业务规则开第二个真源——这正是本域反复踩过的「两处事实必然分叉」。
 * 所以这里只做编排：逐项调用<b>被代理的</b>单条方法，让每一项各自落在自己的事务里。
 *
 * <p><b>为什么 batch() 本身不能是 @Transactional</b>：整批一个事务会让「一条冲突/被拒」连带
 * 回滚全部已成功的项，与「逐项成功失败明细」的语义相反；不标事务时每次 worklogService 调用
 * 都经代理开自己的事务（Spring 自调用会让 @Transactional 失效，所以必须注入 worklogService
 * 而不是 this）。
 *
 * <p>失败项只回原因、不抛整批异常：前端要能显示「哪几条没成功、为什么」，而不是一次失败全屏报错。
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class CpmWorklogBatchService {

    /** 单次批量上限：台账一次最多也就 2000 条，200 足够覆盖「一页全选」且防滥用 */
    public static final int MAX_ITEMS = 200;

    /** 动作白名单：不在表里的一律拒绝（默认拒绝，不做模糊匹配） */
    private static final Set<String> ACTIONS = Set.of("complete", "restore", "followUp", "inserted", "delete");

    private final CpmWorklogService worklogService;

    public CpmWorklogDto.BatchResultVO batch(CpmWorklogDto.BatchForm form) {
        String action = form.getAction() == null ? "" : form.getAction().trim();
        if (!ACTIONS.contains(action)) {
            throw new BusinessException("不支援的批量操作");
        }
        List<CpmWorklogDto.BatchItemForm> items = form.getItems();
        if (items == null || items.isEmpty()) {
            throw new BusinessException("請至少選擇一條");
        }
        if (items.size() > MAX_ITEMS) {
            throw new BusinessException("單次批量最多 " + MAX_ITEMS + " 條");
        }
        boolean value = !Boolean.FALSE.equals(form.getValue());
        CpmWorklogDto.BatchResultVO out = new CpmWorklogDto.BatchResultVO();
        for (CpmWorklogDto.BatchItemForm item : items) {
            CpmWorklogDto.BatchItemResultVO result = new CpmWorklogDto.BatchItemResultVO();
            long id = item.getId();
            result.setId(id);
            try {
                result.setTask(apply(action, id, value));
                result.setOk(true);
                out.setSuccess(out.getSuccess() + 1);
            } catch (BusinessException e) {
                // 业务规则拒绝（已取消不可编辑 / 版本冲突 / RDM 拒写等）：原因可直接展示
                result.setOk(false);
                result.setError(e.getMessage());
                out.setFailed(out.getFailed() + 1);
            } catch (RuntimeException e) {
                // 意外故障：只回人话，不外泄异常原文（可能含 SQL/内部路径）
                log.warn("[CpmWorklog] 批量操作异常 action={} id={}: {}", action, id, e.toString());
                result.setOk(false);
                result.setError("操作失敗，請稍後重試");
                out.setFailed(out.getFailed() + 1);
            }
            out.getResults().add(result);
        }
        return out;
    }

    /** 单项落到既有单条入口；返回最新任务（delete 无返回体）。 */
    private CpmWorklogDto.TaskVO apply(String action, long id, boolean value) {
        switch (action) {
            case "complete": {
                // 进度→100：状态由 statusOf 推导为 done；rdm_task 会走同一条回写（缺交付说明则逐项 rejected）
                CpmWorklogDto.TaskForm form = new CpmWorklogDto.TaskForm();
                form.setProgress(100);
                return worklogService.updateTask(id, form);
            }
            case "restore":
                // 恢复取消态：与软删 restore 是两个语义，走专用入口
                return worklogService.restoreState(id);
            case "followUp": {
                CpmWorklogDto.TaskForm form = new CpmWorklogDto.TaskForm();
                form.setFollowUp(value);
                return worklogService.updateTask(id, form);
            }
            case "inserted": {
                // insertedAt 留空：服务端对 inserted 取今天、对 planned 置空
                CpmWorklogDto.TaskForm form = new CpmWorklogDto.TaskForm();
                form.setPlanType(value ? "inserted" : "planned");
                return worklogService.updateTask(id, form);
            }
            case "delete":
                worklogService.deleteTask(id);
                return null;
            default:
                // 白名单已在入口拦过，这里只是编译期穷尽兜底
                throw new BusinessException("不支援的批量操作");
        }
    }
}
