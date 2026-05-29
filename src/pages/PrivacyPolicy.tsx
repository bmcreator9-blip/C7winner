
import Footer from "@/components/Footer";

const PrivacyPolicy = () => {
  return (
    <div className="min-h-screen flex flex-col">
      
      <main className="flex-1 pt-8 pb-12">
        <div className="container mx-auto px-4">
          <div className="max-w-3xl mx-auto">
            <h1 className="text-4xl font-display font-bold mb-8">Privacy Policy</h1>
            
            <div className="glass-card p-8 rounded-2xl space-y-6 text-muted-foreground">
              <section>
                <h2 className="text-xl font-display font-semibold text-foreground mb-3">Overview</h2>
                <p>
                  DreamX is a decentralized exchange interface. We do not collect, store, or process personal data.
                  Your privacy is paramount.
                </p>
              </section>

              <section>
                <h2 className="text-xl font-display font-semibold text-foreground mb-3">Data Collection</h2>
                <p>
                  DreamX does not collect personally identifiable information. All transactions occur directly on the blockchain.
                  We may collect anonymous analytics to improve the user experience.
                </p>
              </section>

              <section>
                <h2 className="text-xl font-display font-semibold text-foreground mb-3">Wallet Connection</h2>
                <p>
                  When you connect your wallet, you're interacting directly with smart contracts on the blockchain.
                  We never have custody of your funds or access to your private keys.
                </p>
              </section>

              <section>
                <h2 className="text-xl font-display font-semibold text-foreground mb-3">Third-Party Services</h2>
                <p>
                  We may use third-party services for analytics and infrastructure. These services have their own privacy policies.
                </p>
              </section>

              <section>
                <h2 className="text-xl font-display font-semibold text-foreground mb-3">Updates</h2>
                <p>
                  This privacy policy may be updated from time to time. Continued use of the service constitutes acceptance of any changes.
                </p>
              </section>
            </div>
          </div>
        </div>
      </main>

      <Footer />
    </div>
  );
};

export default PrivacyPolicy;
