package com.mftb.admin.dto;

import com.mftb.admin.entity.FinAccount;
import lombok.Data;

import java.math.BigDecimal;
import java.util.LinkedHashMap;
import java.util.Map;

/**
 * 推廣金餘額視圖（下單頁專用）。
 * <p>
 * 只返回「單個集團 + 單個品牌」的餘額，不提供列表/枚舉能力：廣告投放下單頁需要展示並預校驗
 * 商戶推廣金餘額，但不應因此獲得翻閱全部集團財務數據的權限（{@code /fin/accounts} 列表仍只對
 * 賬戶餘額菜單開放）。
 */
@Data
public class FinAccountBalanceVO {

    /** 集團編碼（group_code） */
    private String groupId;

    /** 資產品牌 */
    private String brand;

    /** 已解析的钱包币种。 */
    private String currencyCode;
    private String territoryCode;

    /**
     * 是否存在賬戶記錄。
     * <p>false 表示該集團+品牌尚未產生充值/轉入記錄，與下單校驗口徑一致地按餘額 0 呈現
     * （{@code FinAccountService#requireUsable} 對無記錄同樣按「餘額為 0」拒絕）。
     */
    private boolean exists;

    /** 虛擬餘額（可投放推廣的推廣金）；無賬戶記錄時為 0 */
    private BigDecimal virtualBalance;

    /**
     * 实收余额（充值时实际支付、尚未消耗的部分）；无账户记录时为 0。
     * <p>商家侧「实收剩余／赠送剩余」的取值来源，与「财务结算系统 > 账户余额」列表两列同源：
     * 充值开启「是否实收」时虚拟余额记满额、实收余额只记实付部分，差额即平台赠送额度；
     * 消耗按充值批次的实收比例同步扣减，因此「虚拟 − 实收」恒等于剩下的赠送额度。
     * 赠送剩余由前端按该恒等式派生，后端不另存冗余字段，避免两处数字漂移。
     */
    private BigDecimal actualBalance;

    /** 賬戶狀態 normal/frozen/mergeFrozen/cancelled；無賬戶記錄時為 null */
    private String status;

    public BillingTypes.MoneyView getMoney() {
        Map<String, BigDecimal> amounts = new LinkedHashMap<>();
        amounts.put("virtualBalance", virtualBalance);
        amounts.put("actualBalance", actualBalance);
        return com.mftb.admin.service.support.BillingMoney.view(currencyCode, amounts);
    }

    public static FinAccountBalanceVO of(String groupId, String brand, FinAccount account) {
        return of(groupId, brand, com.mftb.admin.service.support.BillingMoney.LEGACY_MOP, account);
    }

    public static FinAccountBalanceVO of(String groupId, String brand, String currencyCode, FinAccount account) {
        FinAccountBalanceVO vo = new FinAccountBalanceVO();
        vo.setGroupId(groupId);
        vo.setBrand(brand);
        vo.setCurrencyCode(currencyCode);
        vo.setExists(account != null);
        vo.setVirtualBalance(account == null || account.getVirtualBalance() == null
                ? BigDecimal.ZERO : account.getVirtualBalance());
        vo.setActualBalance(account == null || account.getActualBalance() == null
                ? BigDecimal.ZERO : account.getActualBalance());
        vo.setStatus(account == null ? null : account.getStatus());
        return vo;
    }
}
