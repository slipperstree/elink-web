export const patchMessages={
  "zh": {
    "romSaveType": "ROM 存档类型",
    "romSaveUnknown": "未识别，或游戏无需存档",
    "romAlreadyPatched": "已识别 SRAM 补丁",
    "romSramCompatible": "存档接口为 SRAM，无需转换。",
    "romSaveWarning": "ELink 使用 SRAM 存档。这个 ROM 可能无法正常存档，写入时会默认为该ROM打好SRAM存档补丁。",
    "romSaveTooLarge": "这个 ROM 的存档可能需要 128 KiB，超过当前 64 KiB 存档槽。不能自动转换为兼容 ELink 的存档，保持原 ROM 可能无法正常保存。",
    "romPatchSram": "打 SRAM 存档补丁(推荐)",
    "romKeepOriginal": "保持原 ROM 继续",
    "romPatchUnsupported": "未找到可安全自动转换的完整函数组。你仍可选择原 ROM，但不能保证存档兼容。",
    "romKeepConfirmed": "已选择保持原 ROM，确认写入后继续。",
    "romPatchSaved": "已完成 SRAM 存档补丁并保存在当前浏览器，你可以自行下载补丁后的 ROM。",
    "patchedRomDownload": "下载补丁后的 ROM",
    "patchedRomDownloadLatest": "下载最近保存的补丁 ROM",
    "patchingRom": "正在打 SRAM 补丁并保存…",
    "patcherCredits": "SRAM 补丁器来源与许可",
    "errors": {
      "sramTooLarge": "128 KiB 存档超过 ELink 的 64 KiB 存档槽，无法自动转换。",
      "sramUnsupported": "这个存档类型暂不支持安全自动转换。",
      "sramPatchFailed": "补丁函数匹配不完整、存在冲突或缺少安全空间，未使用补丁结果。",
      "patchStorage": "补丁 ROM 未能完整保存到浏览器，已停止；可重试或选择原 ROM。",
      "patchedRomMissing": "此浏览器尚无补丁 ROM，或对应网站数据已被清除。"
    }
  },
  "en": {
    "romSaveType": "ROM save type",
    "romSaveUnknown": "Unknown, or no save required",
    "romAlreadyPatched": "SRAM patch detected",
    "romSramCompatible": "Uses SRAM; no conversion is needed.",
    "romSaveWarning": "ELink uses SRAM saves. This ROM may not save correctly. An SRAM save patch is selected by default and will be applied when writing.",
    "romSaveTooLarge": "This ROM may need a 128 KiB save, exceeding the current 64 KiB slot. Automatic conversion for ELink is unavailable; the original ROM may not save correctly.",
    "romPatchSram": "Apply SRAM save patch (recommended)",
    "romKeepOriginal": "Continue with original ROM",
    "romPatchUnsupported": "No complete supported hook set was identified for safe conversion. You may continue with the original ROM, but save compatibility is uncertain.",
    "romKeepConfirmed": "Original ROM selected. Confirm the write to continue.",
    "romPatchSaved": "The SRAM-patched ROM is saved in this browser. You can download it below.",
    "patchedRomDownload": "Download patched ROM",
    "patchedRomDownloadLatest": "Download last patched ROM",
    "patchingRom": "Patching SRAM and saving ROM…",
    "patcherCredits": "SRAM patcher source and licenses",
    "errors": {
      "sramTooLarge": "A 128 KiB save exceeds the ELink 64 KiB slot; automatic conversion is unavailable.",
      "sramUnsupported": "Safe automatic conversion is unavailable for this save type.",
      "sramPatchFailed": "Incomplete hooks, conflicting writes or insufficient safe space. The patched result was not used.",
      "patchStorage": "The patched ROM could not be saved completely in this browser. Retry or choose the original ROM.",
      "patchedRomMissing": "No patched ROM is stored in this browser, or site data was cleared."
    }
  },
  "zh-Hant": {
    "romSaveType": "ROM 存檔類型",
    "romSaveUnknown": "未識別，或遊戲不需要存檔",
    "romAlreadyPatched": "已識別 SRAM 補丁",
    "romSramCompatible": "存檔介面為 SRAM，無需轉換。",
    "romSaveWarning": "ELink 使用 SRAM 存檔。這個 ROM 可能無法正常存檔，寫入時預設會為此 ROM 套用 SRAM 存檔補丁。",
    "romSaveTooLarge": "這個 ROM 的存檔可能需要 128 KiB，超過目前 64 KiB 存檔槽，無法自動轉換為相容 ELink 的存檔。原始 ROM 可能無法正常儲存。",
    "romPatchSram": "套用 SRAM 存檔補丁(推薦)",
    "romKeepOriginal": "使用原始 ROM 繼續",
    "romPatchUnsupported": "未找到可安全自動轉換的完整函式組。仍可選擇原始 ROM，但無法保證存檔相容。",
    "romKeepConfirmed": "已選擇原始 ROM，確認寫入後繼續。",
    "romPatchSaved": "已完成 SRAM 存檔補丁並儲存於目前瀏覽器，你可以自行下載套用補丁後的 ROM。",
    "patchedRomDownload": "下載套用補丁後的 ROM",
    "patchedRomDownloadLatest": "下載最近儲存的補丁 ROM",
    "patchingRom": "正在套用 SRAM 補丁並儲存…",
    "patcherCredits": "SRAM 補丁器來源與授權",
    "errors": {
      "sramTooLarge": "128 KiB 存檔超過 ELink 的 64 KiB 存檔槽，無法自動轉換。",
      "sramUnsupported": "這個存檔類型暫不支援安全自動轉換。",
      "sramPatchFailed": "函式比對不完整、存在衝突或缺少安全空間，未使用補丁結果。",
      "patchStorage": "補丁 ROM 未能完整儲存到瀏覽器，已停止；可重試或選擇原始 ROM。",
      "patchedRomMissing": "此瀏覽器尚無補丁 ROM，或對應網站資料已清除。"
    }
  },
  "ja": {
    "romSaveType": "ROM のセーブ形式",
    "romSaveUnknown": "不明、またはセーブ不要",
    "romAlreadyPatched": "SRAM パッチ適用済み",
    "romSramCompatible": "SRAM 方式です。変換は不要です。",
    "romSaveWarning": "ELink は SRAM セーブを使用します。この ROM は正常にセーブできない可能性があります。初期設定では、書き込み時に SRAM セーブパッチを適用します。",
    "romSaveTooLarge": "128 KiB のセーブが必要な可能性があり、現在の 64 KiB 領域を超えます。ELink 向けの自動変換はできません。元の ROM ではセーブできない可能性があります。",
    "romPatchSram": "SRAM セーブパッチを適用（推奨）",
    "romKeepOriginal": "元の ROM で続ける",
    "romPatchUnsupported": "安全な変換に必要な関数一式を確認できませんでした。元の ROM で続行できますが、セーブの互換性は保証できません。",
    "romKeepConfirmed": "元の ROM を選択しました。書き込みを確認して続行してください。",
    "romPatchSaved": "パッチ済み ROM をこのブラウザーに保存しました。以下からダウンロードできます。",
    "patchedRomDownload": "パッチ済み ROM をダウンロード",
    "patchedRomDownloadLatest": "最後のパッチ済み ROM をダウンロード",
    "patchingRom": "SRAM パッチを適用して保存中…",
    "patcherCredits": "SRAM パッチャーの出典とライセンス",
    "errors": {
      "sramTooLarge": "128 KiB のセーブは ELink の 64 KiB 領域を超えるため自動変換できません。",
      "sramUnsupported": "このセーブ形式は安全な自動変換に対応していません。",
      "sramPatchFailed": "関数の不足、書き込みの競合、空き領域の不足によりパッチ結果を使用しませんでした。",
      "patchStorage": "パッチ済み ROM をブラウザーに完全に保存できませんでした。再試行するか、元の ROM を選択してください。",
      "patchedRomMissing": "このブラウザーにパッチ済み ROM がないか、サイトデータが消去されています。"
    }
  }
};
