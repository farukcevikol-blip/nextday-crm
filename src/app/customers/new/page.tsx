import { CustomerForm } from "@/components/CustomerForm";

export default async function NewCustomer({ searchParams }: { searchParams: Promise<{ msg?: string }> }) {
  const sp = await searchParams;
  return (
    <>
      <h1>Add customer</h1>
      {sp.msg && <p style={{ color: "#b42318" }}>⚠️ {sp.msg}</p>}
      <CustomerForm />
    </>
  );
}
