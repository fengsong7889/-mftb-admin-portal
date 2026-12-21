/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属专有软件组成部分，完整许可见仓库根目录 LICENSE。
 */
package com.mftb.admin.dto;

import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.util.List;
import java.util.Map;

/** 本域 API 契约；交易地区、经营币种和界面语言是三个独立维度。 */
public final class BillingTypes {
    private BillingTypes() {}
    public record CurrencyView(String currencyCode, String nameZh, String nameEn, String symbol,
                               int minorUnit, boolean enabled, long version) {}
    public record TerritoryView(String territoryCode, String countryCode, String currencyCode,
                                String nameZh, String nameEn, String nameKey, boolean enabled, long version) {}
    public record Metadata(String defaultTerritoryCode, String moneyMode, String contextVersion,
                           List<TerritoryView> territories, List<CurrencyView> currencies) {}
    public record MoneyView(String currencyCode, Map<String, String> amounts) {}
    public record Availability(boolean marketEnabled, boolean pricingConfigured, boolean accountExists,
                               boolean transactionAllowed, String reason) {}
    public record Context(String territoryCode, String currencyCode, String contextVersion,
                          Availability availability) {}
    public record CurrencyEdit(@NotBlank @Pattern(regexp="[A-Z]{3}") String currencyCode,
                               @NotBlank @Size(max=64) String nameZh, @NotBlank @Size(max=64) String nameEn,
                               @NotBlank @Size(max=16) String symbol, @Min(0) @Max(3) int minorUnit,
                               boolean enabled, @NotNull @PositiveOrZero Long expectedVersion,
                               @NotBlank String expectedContextVersion) {}
    public record TerritoryEdit(@NotBlank @Pattern(regexp="[A-Z]{2}") String territoryCode,
                                @NotBlank @Pattern(regexp="[A-Z]{2}") String countryCode,
                                @NotBlank @Pattern(regexp="[A-Z]{3}") String currencyCode,
                                @NotBlank @Size(max=64) String nameZh, @NotBlank @Size(max=64) String nameEn,
                                boolean enabled, @NotNull @PositiveOrZero Long expectedVersion,
                                @NotBlank String expectedContextVersion) {}
    public record DefaultEdit(@NotBlank @Pattern(regexp="[A-Z]{2}") String territoryCode,
                              @NotBlank String expectedContextVersion) {}
    public record MarketEdit(@NotBlank @Size(max=64) String brand,
                             @NotBlank @Pattern(regexp="[A-Z]{2}") String territoryCode,
                             boolean enabled, @NotNull @PositiveOrZero Long expectedVersion) {}
    public record GroupEdit(@NotBlank @Pattern(regexp="[A-Z]{2}") String defaultBillingTerritoryCode,
                            @NotNull @Size(min=1,max=200) List<@Valid MarketEdit> markets,
                            @NotBlank String expectedContextVersion) {}
    public record MarketView(String brand, String territoryCode, boolean enabled, long version) {}
    public record GroupView(String defaultBillingTerritoryCode, List<MarketView> markets, String contextVersion, List<String> brands) {}
}
