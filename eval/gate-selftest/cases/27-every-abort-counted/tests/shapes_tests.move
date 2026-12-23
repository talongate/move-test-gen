module pkg::shapes_tests {
    #[test]
    #[expected_failure(abort_code = pkg::shapes::EOne)]
    fun base_aborts_with_eone() {
    }
}
