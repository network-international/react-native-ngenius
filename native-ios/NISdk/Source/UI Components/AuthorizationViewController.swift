//
//  AutorizationViewController.swift
//  NISdk
//
//  Created by Johnny Peter on 19/08/19.
//  Copyright © 2019 Network International. All rights reserved.
//

import Foundation

class AuthorizationViewController: UIViewController {
    var authorizationLabel: UILabel {
        let authLabel = UILabel()
        authLabel.text = "Authenticating Payment".localized
        authLabel.textColor = NISdk.sharedInstance.niSdkColors.payPageLabelColor
        return authLabel
    }
    
    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = NISdk.sharedInstance.niSdkColors.payPageBackgroundColor
        
        let spinner = UIActivityIndicatorView(style: .medium)
        spinner.color = NISdk.sharedInstance.niSdkColors.progressLoaderColor ?? .gray
        spinner.isHidden = false
        spinner.startAnimating()
        
        let vStack = UIStackView(arrangedSubviews: [authorizationLabel, spinner])
        vStack.axis = .vertical
        vStack.spacing = 0
        vStack.alignment = .center
        
        view.addSubview(vStack)
        vStack.anchor(top: nil,
                      leading: view.safeAreaLayoutGuide.leadingAnchor,
                      bottom: nil,
                      trailing: view.safeAreaLayoutGuide.trailingAnchor,
                      padding: .zero,
                      size: CGSize(width: 0, height: 100))
        
        vStack.centerXAnchor.constraint(equalTo: view.centerXAnchor).isActive = true
        vStack.centerYAnchor.constraint(equalTo: view.centerYAnchor).isActive = true
    }
    
    override func viewWillAppear(_ animated: Bool) {
        super.viewWillAppear(animated)
        self.parent?.navigationController?.setNavigationBarHidden(true, animated: animated)
    }
}
