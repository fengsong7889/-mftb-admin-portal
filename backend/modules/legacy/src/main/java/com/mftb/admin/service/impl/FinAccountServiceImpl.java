package com.mftb.admin.service.impl;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import com.mftb.admin.common.BusinessException;
import com.mftb.admin.dto.FinAccountBalanceVO;
import com.mftb.admin.dto.FinAccountQuery;
import com.mftb.admin.dto.FinAccountVO;
import com.mftb.admin.dto.PageResult;
import com.mftb.admin.entity.BizMerchantGroup;
import com.mftb.admin.entity.FinAccount;
import com.mftb.admin.mapper.BizMerchantGroupMapper;
import com.mftb.admin.mapper.FinAccountMapper;
import com.mftb.admin.service.DataScopeService;
import com.mftb.admin.service.FinAccountService;
import com.mftb.admin.service.BillingMetadataService;
import com.mftb.admin.service.support.BillingException;
import com.mftb.admin.service.support.BillingMoney;
import org.springframework.dao.DuplicateKeyException;
import com.mftb.admin.util.OperatorResolver;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;

import java.math.BigDecimal;
import java.util.List;
import java.util.Set;

/**
 * 推广金账户服务实现
 */
@Service
@RequiredArgsConstructor
public class FinAccountServiceImpl implements FinAccountService {

    /** 账户状态 */
    public static final String STATUS_NORMAL = "normal";
    public static final String STATUS_FROZEN = "frozen";
    public static final String STATUS_MERGE_FROZEN = "mergeFrozen";
    public static final String STATUS_CANCELLED = "cancelled";

    private final FinAccountMapper accountMapper;
    private final BizMerchantGroupMapper groupMapper;
    private final OperatorResolver operatorResolver;
    /** V0 Sprint 1 §B.7：账户列表与 AI 内置工具同源，无授权不展示。 */
    private final DataScopeService dataScopeService;
    private final com.mftb.admin.service.PermissionService permissionService;

    @Override
    public PageResult<FinAccountVO> page(FinAccountQuery query) {
        // 以集团管理数据为源按「集团×品牌」派生：集团有对应品牌门店才展示，未开户显示零余额
        // 非超管仅可见已授权集团（与 AdOrderServiceImpl 同源）；空集合直接短路避免全量泄露
        Set<String> authorizedGroups = com.mftb.admin.service.FinReadAccess.require(
                "account-balance", operatorResolver, permissionService, dataScopeService);
        if (authorizedGroups != null && authorizedGroups.isEmpty()) {
            return new PageResult<>(List.of(), 0L);
        }
        String currency = StringUtils.hasText(query.getCurrencyCode()) ? query.getCurrencyCode() : BillingMoney.LEGACY_MOP;
        requireCurrency(currency);
        long total = BillingMoney.LEGACY_MOP.equals(currency)
                ? accountMapper.countDerived(query.getGroupId(), query.getGroupName(), query.getBrand(), query.getStatus(), authorizedGroups)
                : accountMapper.countDerivedCurrency(query.getGroupId(), query.getGroupName(), query.getBrand(), query.getStatus(), authorizedGroups, currency);
        long size = PageResult.normalizeSize(query.getSize());
        long offset = (PageResult.normalizePage(query.getPage()) - 1) * size;
        List<FinAccountVO> records = total == 0 ? List.of()
                : BillingMoney.LEGACY_MOP.equals(currency)
                ? accountMapper.selectDerivedPage(query.getGroupId(), query.getGroupName(), query.getBrand(), query.getStatus(), authorizedGroups, offset, size)
                : accountMapper.selectDerivedCurrencyPage(query.getGroupId(), query.getGroupName(), query.getBrand(), query.getStatus(), authorizedGroups, currency, offset, size);
        return new PageResult<>(records, total);
    }

    @Override
    public FinAccountBalanceVO getBalance(String groupCode, String brand) {
        return getBalance(groupCode, brand, BillingMoney.LEGACY_MOP);
    }

    @Override
    public FinAccountBalanceVO getBalance(String groupCode, String brand, String currencyCode) {
        // 与下单链路 AdSales*ServiceImpl#requireGroupAccess 同源：数据权限不含该集团时同样拒绝，
        // 避免「看得到余额却下不了单」的口径不一致；前端按失败处理为 '--'
        Set<String> authorizedGroups = dataScopeService.resolveAuthorizedGroupCodes();
        if (authorizedGroups != null && !authorizedGroups.contains(groupCode)) {
            throw new BusinessException("無權訪問該商家集團");
        }
        // 只读：不建户、不改状态；无记录时由 VO 归一为 exists=false + 余额 0
        return FinAccountBalanceVO.of(groupCode, brand, currencyCode, findByCurrency(groupCode, brand, currencyCode, false));
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public void freeze(String groupId, String brand) {
        freeze(groupId, brand, BillingMoney.LEGACY_MOP);
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public void freeze(String groupId, String brand, String currencyCode) {
        requireGroupScope(groupId);
        getOrCreate(groupId, null, brand, currencyCode);
        FinAccount account = requireAccount(groupId, brand, currencyCode);
        if (STATUS_MERGE_FROZEN.equals(account.getStatus())) {
            throw new BusinessException("該賬戶處於合並凍結中，請先處理合並流程");
        }
        if (STATUS_CANCELLED.equals(account.getStatus())) {
            throw new BusinessException("該賬戶已注銷，無法凍結");
        }
        account.setStatus(STATUS_FROZEN);
        account.setUpdatedBy(operatorResolver.currentOperatorName());
        accountMapper.updateById(account);
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public void unfreeze(String groupId, String brand) {
        unfreeze(groupId, brand, BillingMoney.LEGACY_MOP);
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public void unfreeze(String groupId, String brand, String currencyCode) {
        requireGroupScope(groupId);
        FinAccount account = findByCurrency(groupId, brand, currencyCode, true);
        if (account == null) {
            // 未开户即默认正常状态，无需解冻
            return;
        }
        if (STATUS_MERGE_FROZEN.equals(account.getStatus())) {
            throw new BusinessException("合並凍結賬戶需通過商戶合並流程解凍");
        }
        if (STATUS_CANCELLED.equals(account.getStatus())) {
            throw new BusinessException("該賬戶已注銷，無法解凍");
        }
        account.setStatus(STATUS_NORMAL);
        account.setUpdatedBy(operatorResolver.currentOperatorName());
        accountMapper.updateById(account);
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public FinAccount getOrCreate(String groupId, String groupName, String brand) {
        return getOrCreate(groupId, groupName, brand, BillingMoney.LEGACY_MOP);
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public FinAccount getOrCreate(String groupId, String groupName, String brand, String currencyCode) {
        FinAccount account = findByCurrency(groupId, brand, currencyCode, false);
        if (account != null) {
            return account;
        }
        account = new FinAccount();
        account.setGroupCode(groupId);
        account.setGroupName(StringUtils.hasText(groupName) ? groupName : resolveGroupName(groupId));
        account.setBrand(brand);
        account.setCurrencyCode(currencyCode);
        account.setVirtualBalance(BigDecimal.ZERO);
        account.setActualBalance(BigDecimal.ZERO);
        account.setStatus(STATUS_NORMAL);
        account.setUpdatedBy(operatorResolver.currentOperatorName());
        try {
            accountMapper.insert(account);
            return account;
        } catch (DuplicateKeyException conflict) {
            // 并发首次开户读同一个钱包；逻辑删除记录不能通过重新建户绕过生命周期。
            FinAccount winner = findByCurrency(groupId, brand, currencyCode, true);
            if (winner == null) throw new BillingException(409, "ACCOUNT_LIFECYCLE_CONFLICT", "賬戶生命周期或兼容索引衝突，不能重建錢包");
            return winner;
        }
    }

    @Override
    public FinAccount find(String groupId, String brand) {
        return findByGroupBrand(groupId, brand);
    }

    @Override
    public FinAccount find(String groupId, String brand, String currencyCode) {
        return findByCurrency(groupId, brand, currencyCode, false);
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public FinAccount lockAccount(String groupId, String brand, String currencyCode) {
        return findByCurrency(groupId, brand, currencyCode, true);
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public FinAccount requireUsable(String groupId, String brand) {
        return requireUsable(groupId, brand, BillingMoney.LEGACY_MOP);
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public FinAccount requireUsable(String groupId, String brand, String currencyCode) {
        // 集团有门店即视为已开通账户（列表按集团×品牌派生零余额行），
        // 未充值前无账户记录，按余额为 0 提示，避免「尚未开通」文案让人误解
        FinAccount account = findByCurrency(groupId, brand, currencyCode, true);
        if (account == null) {
            throw new BusinessException("集團 " + groupId + " 品牌 " + brandLabel(brand) + " 推广金账户余额为 0，无法发起资金操作，请先充值");
        }
        if (STATUS_FROZEN.equals(account.getStatus())) {
            throw new BusinessException("集團 " + groupId + " 品牌 " + brandLabel(brand) + " 账户已冻结，无法发起资金操作");
        }
        if (STATUS_MERGE_FROZEN.equals(account.getStatus())) {
            throw new BusinessException("集團 " + groupId + " 品牌 " + brandLabel(brand) + " 账户处于合并冻结中，无法发起资金操作");
        }
        if (STATUS_CANCELLED.equals(account.getStatus())) {
            throw new BusinessException("集團 " + groupId + " 品牌 " + brandLabel(brand) + " 账户已注销，无法发起资金操作");
        }
        return account;
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public void changeBalance(String groupId, String brand, BigDecimal virtualDelta, BigDecimal actualDelta) {
        changeBalance(groupId, brand, BillingMoney.LEGACY_MOP, virtualDelta, actualDelta);
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public void changeBalance(String groupId, String brand, String currencyCode, BigDecimal virtualDelta, BigDecimal actualDelta) {
        FinAccount account = requireAccount(groupId, brand, currencyCode);
        if ((virtualDelta != null && virtualDelta.scale() > 2) || (actualDelta != null && actualDelta.scale() > 2))
            throw new BillingException(422, "AMOUNT_SCALE_INVALID", "賬戶金額精度超過兩位小數");
        if (virtualDelta != null) {
            BigDecimal next = nonNull(account.getVirtualBalance()).add(virtualDelta);
            if (virtualDelta.signum() < 0 && next.signum() < 0) throw new BusinessException("推廣金餘額不足，不能透支錢包");
            account.setVirtualBalance(next);
        }
        if (actualDelta != null) {
            account.setActualBalance(nonNull(account.getActualBalance()).add(actualDelta));
        }
        account.setUpdatedBy(operatorResolver.currentOperatorName());
        accountMapper.updateById(account);
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public void updateStatus(String groupId, String brand, String status) {
        updateStatus(groupId, brand, BillingMoney.LEGACY_MOP, status);
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public void updateStatus(String groupId, String brand, String currencyCode, String status) {
        FinAccount account = requireAccount(groupId, brand, currencyCode);
        account.setStatus(status);
        account.setUpdatedBy(operatorResolver.currentOperatorName());
        accountMapper.updateById(account);
    }

    /** 按集团ID+品牌查询账户 */
    private FinAccount findByGroupBrand(String groupId, String brand) {
        return findByCurrency(groupId, brand, BillingMoney.LEGACY_MOP, false);
    }

    private FinAccount findByCurrency(String groupId, String brand, String currencyCode, boolean lock) {
        if (!StringUtils.hasText(groupId) || !StringUtils.hasText(brand))
            throw new BillingException(422, "BILLING_CONTEXT_REQUIRED", "錢包必須指定集團與品牌");
        requireCurrency(currencyCode);
        var wrapper = new LambdaQueryWrapper<FinAccount>().eq(FinAccount::getGroupCode, groupId)
                .eq(FinAccount::getBrand, brand).eq(FinAccount::getCurrencyCode, currencyCode);
        if (lock) wrapper.last("FOR UPDATE");
        return accountMapper.selectOne(wrapper);
    }

    private void requireCurrency(String currencyCode) {
        BillingMetadataService.validateCurrencyCode(currencyCode);
        if (!BillingMoney.LEGACY_MOP.equals(currencyCode) && accountMapper.knownCurrency(currencyCode) != 1)
            throw new BillingException(422, "CURRENCY_UNKNOWN", "錢包幣種未配置或精度不受支持");
    }

    private void requireGroupScope(String groupCode) {
        Set<String> groups = dataScopeService.resolveAuthorizedGroupCodes();
        if (groups != null && !groups.contains(groupCode)) throw new BillingException(403, "BILLING_SCOPE_FORBIDDEN", "無權操作該集團錢包");
    }

    /** 按集团ID+品牌查询账户，不存在时抛异常 */
    private FinAccount requireAccount(String groupId, String brand) {
        return requireAccount(groupId, brand, BillingMoney.LEGACY_MOP);
    }

    private FinAccount requireAccount(String groupId, String brand, String currencyCode) {
        FinAccount account = findByCurrency(groupId, brand, currencyCode, true);
        if (account == null) {
            throw new BusinessException("集團 " + groupId + " 品牌 " + brandLabel(brand) + " 尚未开通推广金账户");
        }
        return account;
    }

    /** 品牌展示名（flashBee=闪蜂） */
    private static String brandLabel(String brand) {
        return "flashBee".equals(brand) ? "闪蜂" : String.valueOf(brand);
    }

    /** 从集团档案补齐集团名称 */
    private String resolveGroupName(String groupId) {
        BizMerchantGroup group = groupMapper.selectOne(
                new LambdaQueryWrapper<BizMerchantGroup>().eq(BizMerchantGroup::getGroupCode, groupId));
        return group != null ? group.getGroupName() : groupId;
    }

    private static BigDecimal nonNull(BigDecimal value) {
        return value == null ? BigDecimal.ZERO : value;
    }

    @Override
    public List<FinAccount> findAccountsByGroupCode(String groupCode) {
        Set<String> groups = com.mftb.admin.service.FinReadAccess.require(
                "account-balance", operatorResolver, permissionService, dataScopeService);
        if (groups != null && !groups.contains(groupCode)) throw new BusinessException(404, "賬戶不存在或無權查看");
        return accountMapper.selectList(
                new LambdaQueryWrapper<FinAccount>()
                        .eq(FinAccount::getGroupCode, groupCode));
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public void fixBalance(String groupId, String brand, FinAccount account) {
        FinAccount existing = requireAccount(groupId, brand);
        existing.setVirtualBalance(account.getVirtualBalance());
        existing.setActualBalance(account.getActualBalance());
        existing.setUpdatedBy("system-fix");
        accountMapper.updateById(existing);
    }
}
