use super::{media_cli::parse_box, Error};
use clap::Args;
use serde_json::Value;

#[derive(Args, Default)]
pub struct Query {
    /// 图层类型，text 只匹配可编辑文字，mark 只匹配参数化图形，fill 包含参数化图形
    #[arg(long, alias = "type")]
    kind: Option<String>,
    /// 图层名包含的文字
    #[arg(long, alias = "layer-name")]
    contains: Option<String>,
    /// 返回包围框与此 UV 区域相交的图层，左,上,右,下
    #[arg(long)]
    region: Option<String>,
    /// 如 id,name,color,bounds,editable,content,marking。editable 表示可改文字或填充颜色
    #[arg(long, value_delimiter = ',')]
    pub fields: Vec<String>,
}

impl Query {
    pub fn apply(&self, value: &mut Value) -> Result<(), Error> {
        let region = self
            .region
            .as_deref()
            .map(parse_box)
            .transpose()
            .map_err(super::scene_error)?;
        for key in &self.fields {
            if !matches!(
                key.as_str(),
                "id" | "name"
                    | "kind"
                    | "type"
                    | "text"
                    | "marking"
                    | "color"
                    | "x"
                    | "y"
                    | "scale"
                    | "rotation"
                    | "space"
                    | "bounds"
                    | "locked"
                    | "visible"
                    | "parentId"
                    | "values"
                    | "channels"
                    | "maps"
                    | "documentMaps"
                    | "materialId"
                    | "editable"
                    | "content"
                    | "editability"
                    | "mask"
            ) {
                return Err(Error::new("usage", format!("未知图层字段 {key}")));
            }
        }
        let select = |entry: &mut Value| {
            if let Some(rows) = entry.get_mut("layers").and_then(Value::as_array_mut) {
                rows.retain(|l| {
                    self.kind
                        .as_ref()
                        .is_none_or(|k| l["kind"] == *k || l["type"] == *k)
                        && self
                            .contains
                            .as_ref()
                            .is_none_or(|s| l["name"].as_str().is_some_and(|name| name.contains(s)))
                        && region.is_none_or(|[x, y, r, b]| {
                            let Ok([left, top, right, bottom]) =
                                serde_json::from_value::<[f64; 4]>(l["bounds"].clone())
                            else {
                                return false;
                            };
                            left < r && top < b && right > x && bottom > y
                        })
                });
                if !self.fields.is_empty() {
                    for row in rows {
                        if self.fields.iter().any(|v| v == "editable") {
                            row["editable"] = if row["type"] == "text" {
                                Value::Bool(
                                    row["editability"]["color"]["code"] == "inactive_channel",
                                )
                            } else {
                                row["editability"]["color"]["editable"].clone()
                            };
                        }
                        if self.fields.iter().any(|v| v == "content") && row["text"].is_object() {
                            row["content"] = row["text"]["content"].clone();
                        }
                        if let Some(obj) = row.as_object_mut() {
                            obj.retain(|k, _| self.fields.contains(k));
                        }
                    }
                }
            }
        };
        select(value);
        if let Some(slots) = value.get_mut("slots").and_then(Value::as_array_mut) {
            slots.iter_mut().for_each(select);
        }
        Ok(())
    }
}
