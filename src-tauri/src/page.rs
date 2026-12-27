//! Web pages on an iPad. The app cannot start a browser there, and iOS would pause it
//! behind one, so that nobody hears the answer of a sign-in. So Safari opens inside the
//! app. It is a view of the system, and the app sees nothing of what happens in it.
use objc2::{
    msg_send,
    rc::{Allocated, Retained},
    runtime::{AnyClass, AnyObject, Bool},
    ClassType,
};
use objc2_foundation::{NSString, NSURL};
use std::sync::OnceLock;
use tauri::{AppHandle, Manager};

#[link(name = "SafariServices", kind = "framework")]
extern "C" {
    #[link_name = "OBJC_CLASS_$_SFSafariViewController"]
    static SAFARI: AnyClass;
}
static APP: OnceLock<AppHandle> = OnceLock::new();

pub fn set_up(app: &AppHandle) {
    let _ = APP.set(app.clone());
    lemmahop_core::connect::browser(show);
}

/// Shows a page, or closes the one that is open.
fn show(url: Option<&str>) {
    let Some(window) = APP
        .get()
        .and_then(|app| app.webview_windows().into_values().next())
    else {
        return;
    };
    let url = url.map(str::to_owned);
    // Tauri runs this on the main thread, where views belong.
    let _ = window.with_webview(move |view| {
        // SAFETY: the controller of the window lives as long as the app, all of this is on
        // the main thread, and the types are those of UIKit and SafariServices.
        unsafe {
            let Some(host) = view.view_controller().cast::<AnyObject>().as_ref() else {
                return;
            };
            let shown: Option<Retained<AnyObject>> = msg_send![host, presentedViewController];
            let ours = shown.as_ref().is_some_and(|page| {
                let ours: Bool = msg_send![&**page, isKindOfClass: &SAFARI];
                ours.as_bool()
            });
            let none: *const AnyObject = std::ptr::null();
            if ours {
                // At once when another page follows. It could not appear during the animation.
                let _: () = msg_send![host,
                    dismissViewControllerAnimated: Bool::new(url.is_none()),
                    completion: none.cast::<block2::Block<dyn Fn()>>()];
            }
            let Some(url) = url.filter(|u| u.starts_with("https://") || u.starts_with("http://"))
            else {
                return;
            };
            let url: Option<Retained<NSURL>> =
                msg_send![NSURL::class(), URLWithString: &*NSString::from_str(&url)];
            let Some(url) = url else { return };
            let page: Allocated<AnyObject> = msg_send![&SAFARI, alloc];
            let page: Retained<AnyObject> = msg_send![page, initWithURL: &*url];
            let _: () = msg_send![host,
                presentViewController: &*page,
                animated: Bool::YES,
                completion: none.cast::<block2::Block<dyn Fn()>>()];
        }
    });
}
