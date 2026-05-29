
import Footer from "@/components/Footer";

const Terms = () => {
  return (
    <div className="min-h-screen flex flex-col">
      
      <main className="flex-1 pt-8 pb-12">
        <div className="container mx-auto px-4">
          <div className="max-w-3xl mx-auto">
            <h1 className="text-4xl font-display font-bold mb-8">Terms of Service</h1>
            
            <div className="glass-card p-8 rounded-2xl space-y-6 text-muted-foreground">
              <section>
                <h2 className="text-xl font-display font-semibold text-foreground mb-3">Acceptance of Terms</h2>
                <p>
                  By accessing and using DreamX, you accept and agree to be bound by these Terms of Service.
                </p>
              </section>

              <section>
                <h2 className="text-xl font-display font-semibold text-foreground mb-3">Educational Purpose</h2>
                <p>
                  DreamX is provided for educational and informational purposes only. This is not financial advice.
                  Always do your own research before making any financial decisions.
                </p>
              </section>

              <section>
                <h2 className="text-xl font-display font-semibold text-foreground mb-3">Risk Acknowledgment</h2>
                <p>
                  Trading cryptocurrencies and using DeFi protocols involves significant risk. You may lose some or all of your investment.
                  Only invest what you can afford to lose.
                </p>
              </section>

              <section>
                <h2 className="text-xl font-display font-semibold text-foreground mb-3">No Warranty</h2>
                <p>
                  DreamX is provided "as is" without warranties of any kind. We do not guarantee the accuracy,
                  completeness, or reliability of any information or services.
                </p>
              </section>

              <section>
                <h2 className="text-xl font-display font-semibold text-foreground mb-3">Limitation of Liability</h2>
                <p>
                  To the fullest extent permitted by law, DreamX and its creators shall not be liable for any damages
                  arising from your use of the service.
                </p>
              </section>

              <section>
                <h2 className="text-xl font-display font-semibold text-foreground mb-3">Compliance</h2>
                <p>
                  You are responsible for complying with all applicable laws and regulations in your jurisdiction.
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

export default Terms;
