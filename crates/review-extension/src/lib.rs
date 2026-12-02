use rpi_plugin_sdk::StbStringRef;

rpi_plugin_sdk::string_handler! {
    fn checklist(_args, out, _user) {
        let message = serde_json::json!({
            "kind": "message",
            "text": review_core::checklist(),
        });
        i32::from(!out.write(message.to_string()))
    }
}

rpi_plugin_sdk::export_plugin!(|api| {
    let Some(register) = api.register_command else {
        return 1;
    };
    register(
        StbStringRef::from_str("review-checklist"),
        StbStringRef::from_str("显示代码评审清单"),
        checklist,
    )
});
