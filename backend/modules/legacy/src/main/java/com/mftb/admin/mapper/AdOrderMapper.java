package com.mftb.admin.mapper;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.mftb.admin.dto.AdOrderProductOptionVO;
import com.mftb.admin.entity.AdOrder;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;

import java.util.Collection;
import java.util.List;

/** 推广广告订单主实体（共享核心层，对应「订单列表/详情」） Mapper */
@Mapper
public interface AdOrderMapper extends BaseMapper<AdOrder> {

    /**
     * 商品候选的可见范围条件（与订单列表 {@code page()} 同一口径）。
     * <p>候选来自历史订单明细的商品快照而不是当前团购目录：目录里下架/删除的商品，其历史订单
     * 依然要能被筛出来，否则「按商品找单」对已改名或已下架商品直接失效。
     * <p>只统计商品推广单（target_type=2）：门店推广单没有商品归属，进候选就是噪声。
     * 明细表 biz_ad_order_item_star 本身只承载无敌星星订单，无需再按算法类型收窄。
     * <p>groups=null 表示超管不受集团限制；空集合由服务层直接短路，不会下推到 SQL
     * （{@code IN ()} 不是合法 SQL）。allowNullChannel 与列表口径一致：频道为空的存量单归美食外卖。
     */
    String PRODUCT_OPTION_FROM = "FROM biz_ad_order_item_star gi"
            + " JOIN biz_ad_order o ON o.id = gi.order_id"
            + " WHERE gi.deleted = 0 AND o.deleted = 0 AND o.target_type = 2"
            + "<if test='algoType != null'> AND o.algo_type = #{algoType}</if>"
            + "<if test='groups != null'> AND o.group_code IN"
            + " <foreach collection='groups' item='g' open='(' separator=',' close=')'>#{g}</foreach></if>"
            + "<if test='groupCode != null and groupCode != \"\"'> AND o.group_code = #{groupCode}</if>"
            + "<if test='channels != null and channels.size() > 0'> AND (o.channel IN"
            + " <foreach collection='channels' item='ch' open='(' separator=',' close=')'>#{ch}</foreach>"
            + "<if test='allowNullChannel'> OR o.channel IS NULL</if>)</if>"
            + "<if test='storeCode != null and storeCode != \"\"'>"
            + " AND EXISTS (SELECT 1 FROM biz_groupbuy_product gp"
            + " JOIN biz_groupbuy_product_store ps ON ps.product_id = gp.id"
            + " JOIN biz_store st ON st.id = ps.store_id"
            + " WHERE gp.product_code = gi.product_id AND gp.deleted = 0 AND st.deleted = 0"
            + " AND st.store_code = #{storeCode})</if>"
            + "<if test='keyword != null and keyword != \"\"'>"
            + " AND (gi.product_id LIKE CONCAT('%', #{keyword}, '%')"
            + " OR gi.product_name LIKE CONCAT('%', #{keyword}, '%'))</if>";

    /**
     * 商品候选分页：按商品编码去重，最近出现的订单排前（用户通常在找刚下过的单）。
     * <p>去重与分页都在 SQL 完成，不能取回一页订单再在 Java 里挑商品——那样第 2 页之后
     * 的商品永远出不来，恰好是「已下架历史商品搜不到」的成因。
     */
    @Select("<script>SELECT gi.product_id " + PRODUCT_OPTION_FROM
            + " GROUP BY gi.product_id ORDER BY MAX(o.id) DESC, gi.product_id ASC"
            + " LIMIT #{size} OFFSET #{offset}</script>")
    List<String> selectProductOptionIds(@Param("keyword") String keyword,
                                        @Param("algoType") Integer algoType,
                                        @Param("groupCode") String groupCode,
                                        @Param("storeCode") String storeCode,
                                        @Param("channels") List<Integer> channels,
                                        @Param("allowNullChannel") boolean allowNullChannel,
                                        @Param("groups") Collection<String> groups,
                                        @Param("size") long size,
                                        @Param("offset") long offset);

    /** 商品候选总数（去重后的商品数，作为分页 total） */
    @Select("<script>SELECT COUNT(DISTINCT gi.product_id) " + PRODUCT_OPTION_FROM + "</script>")
    long countProductOptions(@Param("keyword") String keyword,
                            @Param("algoType") Integer algoType,
                            @Param("groupCode") String groupCode,
                            @Param("storeCode") String storeCode,
                            @Param("channels") List<Integer> channels,
                            @Param("allowNullChannel") boolean allowNullChannel,
                            @Param("groups") Collection<String> groups);

    /**
     * 候选商品的名称快照：按明细主键倒序，服务层取每个编码的第一条非空名称（即最新一单的快照）。
     * <p>同样带可见范围条件：从无权查看的订单里取名称，等于绕过数据范围把别的集团的商品名吐出去。
     */
    @Select("<script>SELECT gi.product_id AS productId, gi.product_name AS productName " + PRODUCT_OPTION_FROM
            + " AND gi.product_id IN <foreach collection='codes' item='c' open='(' separator=',' close=')'>#{c}</foreach>"
            + " ORDER BY gi.id DESC</script>")
    List<AdOrderProductOptionVO> selectProductOptionNames(@Param("codes") Collection<String> codes,
                                                         @Param("keyword") String keyword,
                                                         @Param("algoType") Integer algoType,
                                                         @Param("groupCode") String groupCode,
                                                         @Param("storeCode") String storeCode,
                                                         @Param("channels") List<Integer> channels,
                                                         @Param("allowNullChannel") boolean allowNullChannel,
                                                         @Param("groups") Collection<String> groups);
}
