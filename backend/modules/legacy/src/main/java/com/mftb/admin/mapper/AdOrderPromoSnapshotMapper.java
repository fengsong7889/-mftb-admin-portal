/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属作者个人所有的专有软件，完整许可见仓库根目录 LICENSE。
 */
package com.mftb.admin.mapper;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.mftb.admin.entity.AdOrderPromoSnapshot;
import org.apache.ibatis.annotations.*;

@Mapper
public interface AdOrderPromoSnapshotMapper extends BaseMapper<AdOrderPromoSnapshot> {
    @Select("SELECT * FROM biz_ad_order_promo_snapshot WHERE order_id = #{orderId}")
    AdOrderPromoSnapshot find(@Param("orderId") Long orderId);

    /** 冲突只保留已有记录；禁止 IGNORE 吞掉外键、长度或 JSON 错误。 */
    @Insert("INSERT INTO biz_ad_order_promo_snapshot "
            + "(order_id, source, schema_version, data_version, generator_version, eligibility_key, payload, generated_at, updated_at) "
            + "VALUES (#{orderId}, #{source}, #{schemaVersion}, #{dataVersion}, #{generatorVersion}, #{eligibilityKey}, #{payload}, #{generatedAt}, #{updatedAt}) "
            + "ON DUPLICATE KEY UPDATE id = id")
    int insertIfAbsent(AdOrderPromoSnapshot snapshot);

    /** 当前读避免 RR 事务重读首次不存在的旧视图；唯一键冲突后只返回真正落库的数据。 */
    @Select("SELECT * FROM biz_ad_order_promo_snapshot WHERE order_id = #{orderId} FOR UPDATE")
    AdOrderPromoSnapshot current(@Param("orderId") Long orderId);

    @Update("UPDATE biz_ad_order_promo_snapshot SET source = #{snapshot.source}, "
            + "data_version = #{snapshot.dataVersion}, generator_version = #{snapshot.generatorVersion}, "
            + "eligibility_key = #{snapshot.eligibilityKey}, payload = #{snapshot.payload}, "
            + "generated_at = #{snapshot.generatedAt}, updated_at = #{snapshot.updatedAt} "
            + "WHERE order_id = #{snapshot.orderId} AND data_version = #{expectedVersion}")
    int replace(@Param("snapshot") AdOrderPromoSnapshot snapshot, @Param("expectedVersion") long expectedVersion);
}
