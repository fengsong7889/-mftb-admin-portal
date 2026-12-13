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
import com.mftb.admin.dto.DateTimeFormats;
import com.mftb.admin.dto.MerchantFeedbackQuery;
import com.mftb.admin.dto.MerchantFeedbackVO;
import com.mftb.admin.dto.PageResult;
import com.mftb.admin.entity.BizMerchantFeedback;
import com.mftb.admin.entity.BizMerchantGroup;
import com.mftb.admin.entity.BizStore;
import com.mftb.admin.mapper.BizMerchantFeedbackMapper;
import com.mftb.admin.mapper.BizMerchantGroupMapper;
import com.mftb.admin.mapper.BizStoreMapper;
import com.mftb.admin.service.MerchantFeedbackService;
import com.mftb.admin.util.OperatorResolver;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.format.DateTimeParseException;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.function.Function;
import java.util.stream.Collectors;

/**
 * 商家意見服务实现
 * <p>门店/集团名称按 ID 批量反查，避免在 SQL 里拼 join；关键字反查 ID 时限量，
 * 防止把整张门店表塞进 IN 条件。
 */
@Service
@RequiredArgsConstructor
public class MerchantFeedbackServiceImpl implements MerchantFeedbackService {

    /** 状态：1=待处理 2=已处理 */
    private static final int STATUS_PENDING = 1;
    private static final int STATUS_HANDLED = 2;

    /** 登录端口白名单：1=商家端 App 2=商家端 Web */
    private static final Set<Integer> LOGIN_PORTS = Set.of(1, 2);

    /** 关键字/名称反查门店、集团时最多取多少个 ID（防止全表 IN） */
    private static final int MATCH_LIMIT = 200;

    private final BizMerchantFeedbackMapper feedbackMapper;
    private final BizMerchantGroupMapper groupMapper;
    private final BizStoreMapper storeMapper;
    private final OperatorResolver operatorResolver;

    @Override
    public PageResult<MerchantFeedbackVO> list(MerchantFeedbackQuery query) {
        LocalDateTime from = parseDay(query.getFeedbackFrom(), "反饋時間起始", true);
        LocalDateTime to = parseDay(query.getFeedbackTo(), "反饋時間迄止", false);
        if (from != null && to != null && from.isAfter(to)) {
            throw new BusinessException(422, "反饋時間起始不得晚於迄止日期");
        }
        if (query.getLoginPort() != null && !LOGIN_PORTS.contains(query.getLoginPort())) {
            throw new BusinessException(422, "登錄端口僅支持 1=商家端 App、2=商家端 Web");
        }
        if (query.getStatus() != null && !Set.of(STATUS_PENDING, STATUS_HANDLED).contains(query.getStatus())) {
            throw new BusinessException(422, "狀態僅支持 1=待處理、2=已處理");
        }

        LambdaQueryWrapper<BizMerchantFeedback> wrapper = new LambdaQueryWrapper<>();

        // 門店ID / 門店名稱：先收敛成门店 ID，命不中直接返回空页（不能退化成不过滤）
        Set<Long> storeIds = resolveStoreIds(query.getStoreCode(), query.getStoreName());
        if (storeIds != null) {
            if (storeIds.isEmpty()) {
                return new PageResult<>(List.of(), 0L);
            }
            wrapper.in(BizMerchantFeedback::getStoreId, storeIds);
        }
        Set<Long> groupIds = resolveGroupIds(query.getGroupKeyword());
        if (groupIds != null) {
            if (groupIds.isEmpty()) {
                return new PageResult<>(List.of(), 0L);
            }
            wrapper.in(BizMerchantFeedback::getGroupId, groupIds);
        }
        if (StringUtils.hasText(query.getKeyword())) {
            String kw = query.getKeyword().trim();
            wrapper.and(w -> w.like(BizMerchantFeedback::getDescription, kw)
                    .or().like(BizMerchantFeedback::getIssueType, kw)
                    .or().like(BizMerchantFeedback::getContactName, kw)
                    .or().like(BizMerchantFeedback::getUserPhone, kw));
        }
        wrapper.eq(query.getLoginPort() != null, BizMerchantFeedback::getLoginPort, query.getLoginPort());
        wrapper.eq(query.getStatus() != null, BizMerchantFeedback::getStatus, query.getStatus());
        if (from != null) {
            wrapper.ge(BizMerchantFeedback::getFeedbackAt, from);
        }
        if (to != null) {
            wrapper.le(BizMerchantFeedback::getFeedbackAt, to);
        }
        // 反馈时间倒序为主，同秒内按 ID 兜底，保证翻页稳定
        wrapper.orderByDesc(BizMerchantFeedback::getFeedbackAt).orderByDesc(BizMerchantFeedback::getId);

        Page<BizMerchantFeedback> page = new Page<>(PageResult.normalizePage(query.getPage()),
                PageResult.normalizeSize(query.getSize()));
        Page<BizMerchantFeedback> result = feedbackMapper.selectPage(page, wrapper);
        return new PageResult<>(toVOs(result.getRecords()), result.getTotal());
    }

    @Override
    public MerchantFeedbackVO get(Long id) {
        return toVO(requireFeedback(id));
    }

    @Override
    public MerchantFeedbackVO markHandled(Long id) {
        BizMerchantFeedback feedback = requireFeedback(id);
        if (Objects.equals(feedback.getStatus(), STATUS_HANDLED)) {
            // 重复标记会覆盖首次处理人/时间，追溯链就断了，因此直接拒绝而不是幂等吞掉
            throw new BusinessException(422, "該意見已標記為已處理");
        }
        feedback.setStatus(STATUS_HANDLED);
        feedback.setHandledBy(operatorResolver.currentOperatorName());
        feedback.setHandledAt(LocalDateTime.now());
        feedbackMapper.updateById(feedback);
        return toVO(feedback);
    }

    private BizMerchantFeedback requireFeedback(Long id) {
        BizMerchantFeedback feedback = id == null ? null : feedbackMapper.selectById(id);
        if (feedback == null) {
            throw new BusinessException(404, "商家意見不存在");
        }
        return feedback;
    }

    /**
     * 门店条件收敛为 ID 集合。
     *
     * @return {@code null} 表示两个条件都没填（不参与过滤）；空集合表示填了但没命中
     */
    private Set<Long> resolveStoreIds(String storeCode, String storeName) {
        if (!StringUtils.hasText(storeCode) && !StringUtils.hasText(storeName)) {
            return null;
        }
        LambdaQueryWrapper<BizStore> wrapper = new LambdaQueryWrapper<>();
        wrapper.select(BizStore::getId);
        if (StringUtils.hasText(storeCode)) {
            wrapper.like(BizStore::getStoreCode, storeCode.trim());
        }
        if (StringUtils.hasText(storeName)) {
            wrapper.like(BizStore::getStoreName, storeName.trim());
        }
        wrapper.last("LIMIT " + MATCH_LIMIT);
        return storeMapper.selectList(wrapper).stream().map(BizStore::getId).collect(Collectors.toSet());
    }

    /** 集团条件收敛为 ID 集合，语义同 {@link #resolveStoreIds} */
    private Set<Long> resolveGroupIds(String groupKeyword) {
        if (!StringUtils.hasText(groupKeyword)) {
            return null;
        }
        String kw = groupKeyword.trim();
        List<BizMerchantGroup> groups = groupMapper.selectList(new LambdaQueryWrapper<BizMerchantGroup>()
                .select(BizMerchantGroup::getId)
                .and(w -> w.like(BizMerchantGroup::getGroupName, kw).or().like(BizMerchantGroup::getGroupCode, kw))
                .last("LIMIT " + MATCH_LIMIT));
        return groups.stream().map(BizMerchantGroup::getId).collect(Collectors.toSet());
    }

    /** 把 yyyy-MM-dd 解释为当天起点或终点；格式非法直接 422，不静默丢弃条件 */
    private static LocalDateTime parseDay(String text, String label, boolean startOfDay) {
        if (!StringUtils.hasText(text)) {
            return null;
        }
        LocalDate day;
        try {
            day = LocalDate.parse(text.trim());
        } catch (DateTimeParseException e) {
            throw new BusinessException(422, label + "格式應為 yyyy-MM-dd");
        }
        return startOfDay ? day.atStartOfDay() : day.atTime(23, 59, 59);
    }

    private List<MerchantFeedbackVO> toVOs(List<BizMerchantFeedback> records) {
        if (records.isEmpty()) {
            return List.of();
        }
        Set<Long> groupIds = records.stream().map(BizMerchantFeedback::getGroupId)
                .filter(Objects::nonNull).collect(Collectors.toSet());
        Set<Long> storeIds = records.stream().map(BizMerchantFeedback::getStoreId)
                .filter(Objects::nonNull).collect(Collectors.toSet());
        Map<Long, BizMerchantGroup> groupMap = groupIds.isEmpty() ? java.util.Collections.emptyMap()
                : groupMapper.selectBatchIds(groupIds).stream()
                        .collect(Collectors.toMap(BizMerchantGroup::getId, Function.identity()));
        Map<Long, BizStore> storeMap = storeIds.isEmpty() ? java.util.Collections.emptyMap()
                : storeMapper.selectBatchIds(storeIds).stream()
                        .collect(Collectors.toMap(BizStore::getId, Function.identity()));
        return records.stream().map(item -> toVO(item, groupMap.get(item.getGroupId()), storeMap.get(item.getStoreId())))
                .toList();
    }

    private MerchantFeedbackVO toVO(BizMerchantFeedback feedback) {
        BizMerchantGroup group = feedback.getGroupId() == null ? null : groupMapper.selectById(feedback.getGroupId());
        BizStore store = feedback.getStoreId() == null ? null : storeMapper.selectById(feedback.getStoreId());
        return toVO(feedback, group, store);
    }

    private static MerchantFeedbackVO toVO(BizMerchantFeedback feedback, BizMerchantGroup group, BizStore store) {
        MerchantFeedbackVO vo = new MerchantFeedbackVO();
        vo.setId(feedback.getId());
        vo.setGroupId(feedback.getGroupId());
        vo.setGroupCode(group != null ? group.getGroupCode() : null);
        vo.setGroupName(group != null ? group.getGroupName() : null);
        vo.setStoreId(feedback.getStoreId());
        vo.setStoreCode(store != null ? store.getStoreCode() : null);
        vo.setStoreName(store != null ? store.getStoreName() : null);
        vo.setBrand(feedback.getBrand());
        vo.setBizType(feedback.getBizType());
        vo.setIssueType(feedback.getIssueType());
        vo.setDescription(feedback.getDescription());
        vo.setLoginPort(feedback.getLoginPort());
        vo.setAppVersion(feedback.getAppVersion());
        vo.setContactName(feedback.getContactName());
        vo.setUserPhone(feedback.getUserPhone());
        vo.setStatus(feedback.getStatus());
        vo.setFeedbackAt(DateTimeFormats.of(feedback.getFeedbackAt()));
        vo.setHandledBy(feedback.getHandledBy());
        vo.setHandledAt(DateTimeFormats.of(feedback.getHandledAt()));
        return vo;
    }
}
