import UIKit
import AuthenticationServices
import Capacitor

/* Opens GitHub sign-in in Apple's secure sign-in sheet and returns the callback URL (which carries the session tokens). */
@objc(GitHubSignIn)
public class GitHubSignIn: CAPPlugin, CAPBridgedPlugin, ASWebAuthenticationPresentationContextProviding {
    public let identifier = "GitHubSignIn"
    public let jsName = "GitHubSignIn"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "signIn", returnType: CAPPluginReturnPromise),
    ]

    private var session: ASWebAuthenticationSession?
    private let callbackScheme = "ch.easychinese.app"

    @objc func signIn(_ call: CAPPluginCall) {
        guard let urlString = call.getString("url"), let url = URL(string: urlString) else { return call.reject("Missing sign-in address") }
        DispatchQueue.main.async {
            let auth = ASWebAuthenticationSession(url: url, callbackURLScheme: self.callbackScheme) { callbackURL, error in
                self.session = nil
                if let error = error as? ASWebAuthenticationSessionError, error.code == .canceledLogin {
                    return call.reject("cancelled")
                }
                if let error = error { return call.reject(error.localizedDescription) }
                guard let callbackURL = callbackURL else { return call.reject("No response from GitHub sign-in") }
                call.resolve(["url": callbackURL.absoluteString])
            }
            auth.presentationContextProvider = self
            auth.prefersEphemeralWebBrowserSession = false
            self.session = auth
            if !auth.start() { call.reject("Could not open GitHub sign-in") }
        }
    }

    public func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor {
        bridge?.viewController?.view.window ?? ASPresentationAnchor()
    }
}
